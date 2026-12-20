import React, { useEffect, useRef, useState } from 'react';
import { X, Save, ShieldCheck, Upload, FileText, CheckCircle2 } from 'lucide-react';
import {
  AppSettings,
  AudioSourceMode,
  LlmProvider,
  MaxLengthOption,
  ReplyMode,
  SttProvider,
} from '../../shared/types';

interface SettingsPanelProps {
  settings: AppSettings;
  onSave: (updated: AppSettings) => Promise<void>;
  onClose: () => void;
}

const SOURCE_LANGUAGES = [
  { value: 'auto', label: 'Auto Detect (Bengali, Hindi, English...)' },
  { value: 'bn', label: 'Bengali (bn)' },
  { value: 'hi', label: 'Hindi (hi)' },
  { value: 'en', label: 'English (en)' },
  { value: 'es', label: 'Spanish (es)' },
  { value: 'fr', label: 'French (fr)' },
  { value: 'de', label: 'German (de)' },
  { value: 'ar', label: 'Arabic (ar)' },
];

const TARGET_LANGUAGES = [
  'English',
  'Bengali',
  'Hindi',
  'Spanish',
  'French',
  'German',
  'Arabic',
];

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<AppSettings>({
    ...settings,
    hotkeys: { ...settings.hotkeys },
  });
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((devices) => {
        setAudioInputs(devices.filter((d) => d.kind === 'audioinput'));
      })
      .catch(() => {});
  }, []);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result;
      if (typeof content === 'string') {
        setDraft((prev) => ({
          ...prev,
          resumeContext: content,
        }));
        setUploadStatus(`Uploaded: ${file.name} (${(file.size / 1024).toFixed(1)} KB)`);
        setTimeout(() => setUploadStatus(null), 3500);
      }
    };
    reader.readAsText(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="no-drag flex h-full flex-col bg-slate-950/95 text-slate-100 rounded-xl border border-slate-700/70">
      <div className="drag-region flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span className="text-xs font-semibold tracking-wide uppercase text-slate-200">
            Settings (Local Encrypted Storage)
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="no-drag rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {/* STT Provider */}
        <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
          <h3 className="font-semibold text-slate-200">Speech-to-Text (STT)</h3>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Provider</span>
              <select
                value={draft.sttProvider}
                onChange={(e) =>
                  setDraft({ ...draft, sttProvider: e.target.value as SttProvider })
                }
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              >
                <option value="deepgram">Deepgram (Streaming WS)</option>
                <option value="groq">Groq Whisper (VAD Chunks)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Speaker Language</span>
              <select
                value={draft.sourceLanguage}
                onChange={(e) => setDraft({ ...draft, sourceLanguage: e.target.value })}
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              >
                {SOURCE_LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Audio Capture Source</span>
              <select
                value={draft.audioSource}
                onChange={(e) =>
                  setDraft({ ...draft, audioSource: e.target.value as AudioSourceMode })
                }
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              >
                <option value="loopback">System Audio (WASAPI Loopback)</option>
                <option value="mic">Microphone / Stereo Mix</option>
              </select>
            </label>
            {draft.audioSource === 'mic' && (
              <label className="space-y-1">
                <span className="text-slate-400">Input Device</span>
                <select
                  value={draft.micDeviceId}
                  onChange={(e) => setDraft({ ...draft, micDeviceId: e.target.value })}
                  className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
                >
                  <option value="default">Default Input Device</option>
                  {audioInputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Audio Input (${d.deviceId.slice(0, 6)})`}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Deepgram API Key</span>
              <input
                type="password"
                value={draft.deepgramApiKey}
                onChange={(e) => setDraft({ ...draft, deepgramApiKey: e.target.value })}
                placeholder="dg_..."
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Groq API Key</span>
              <input
                type="password"
                value={draft.groqApiKey}
                onChange={(e) => setDraft({ ...draft, groqApiKey: e.target.value })}
                placeholder="gsk_..."
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              />
            </label>
          </div>
        </section>

        {/* LLM Provider */}
        <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
          <h3 className="font-semibold text-slate-200">Translation & Reply LLM</h3>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">LLM Provider</span>
              <select
                value={draft.llmProvider}
                onChange={(e) =>
                  setDraft({ ...draft, llmProvider: e.target.value as LlmProvider })
                }
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              >
                <option value="gemini">Google Gemini</option>
                <option value="claude">Anthropic Claude</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Model</span>
              <input
                type="text"
                value={draft.llmProvider === 'gemini' ? draft.geminiModel : draft.claudeModel}
                onChange={(e) =>
                  draft.llmProvider === 'gemini'
                    ? setDraft({ ...draft, geminiModel: e.target.value })
                    : setDraft({ ...draft, claudeModel: e.target.value })
                }
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Gemini API Key</span>
              <input
                type="password"
                value={draft.geminiApiKey}
                onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
                placeholder="AIza..."
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Claude API Key</span>
              <input
                type="password"
                value={draft.anthropicApiKey}
                onChange={(e) => setDraft({ ...draft, anthropicApiKey: e.target.value })}
                placeholder="sk-ant-..."
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              />
            </label>
          </div>
        </section>

        {/* Languages & Reply Preferences */}
        <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
          <h3 className="font-semibold text-slate-200">Languages & Reply Style</h3>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Translate Into</span>
              <select
                value={draft.targetLanguage}
                onChange={(e) => setDraft({ ...draft, targetLanguage: e.target.value })}
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              >
                {TARGET_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Reply Language</span>
              <select
                value={draft.replyLanguage}
                onChange={(e) => setDraft({ ...draft, replyLanguage: e.target.value })}
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              >
                {TARGET_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Default Tone</span>
              <select
                value={draft.replyMode}
                onChange={(e) => setDraft({ ...draft, replyMode: e.target.value as ReplyMode })}
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              >
                <option value="short">Short</option>
                <option value="casual">Casual</option>
                <option value="polite">Polite</option>
                <option value="custom">Custom</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Answer Depth</span>
              <select
                value={draft.maxLength}
                onChange={(e) =>
                  setDraft({ ...draft, maxLength: e.target.value as MaxLengthOption })
                }
                className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700"
              >
                <option value="short">Short (2-3 sentences)</option>
                <option value="standard">Standard Interview Answer (3-5 sentences)</option>
                <option value="detailed">Detailed / In-Depth (4-6 sentences)</option>
              </select>
            </label>
          </div>

          {/* Resume & Job Profile Context */}
          <div className="space-y-1.5 pt-1 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-300 flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-indigo-400" />
                Resume / CV & Interview Context
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded bg-slate-800 hover:bg-slate-700 px-2 py-0.5 text-[11px] text-indigo-300 border border-slate-700"
              >
                <Upload className="h-3 w-3" />
                Upload Document (.txt, .md, .json)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.json,.csv"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>
            {uploadStatus && (
              <div className="flex items-center gap-1 text-[11px] text-emerald-400">
                <CheckCircle2 className="h-3 w-3" />
                <span>{uploadStatus}</span>
              </div>
            )}
            <textarea
              rows={4}
              value={draft.resumeContext}
              onChange={(e) => setDraft({ ...draft, resumeContext: e.target.value })}
              placeholder="Paste or upload your CV / Resume, projects, skills, tech stack, or job details here. The AI will use this exact background to answer interview questions!"
              className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700 resize-none font-mono text-[11px]"
            />
          </div>

          <label className="block space-y-1">
            <span className="text-slate-400">Role / Extra Instruction</span>
            <textarea
              rows={2}
              value={draft.customInstruction}
              onChange={(e) => setDraft({ ...draft, customInstruction: e.target.value })}
              placeholder="e.g. Senior Frontend React Developer interview. Emphasize performance optimization and state management."
              className="w-full rounded bg-slate-800 px-2 py-1.5 text-slate-100 border border-slate-700 resize-none"
            />
          </label>
        </section>

        {/* Hotkeys */}
        <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
          <h3 className="font-semibold text-slate-200">Global Hotkeys</h3>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['toggleOverlay', 'Show / Hide Overlay'],
                ['toggleClickThrough', 'Click-Through Toggle'],
                ['cycleMode', 'Cycle Reply Mode'],
                ['regenerateReply', 'Regenerate Reply'],
                ['copyReply', 'Copy Suggested Reply'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="space-y-1">
                <span className="text-slate-400">{label}</span>
                <input
                  type="text"
                  value={draft.hotkeys[key]}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      hotkeys: { ...draft.hotkeys, [key]: e.target.value },
                    })
                  }
                  className="w-full rounded bg-slate-800 px-2 py-1 text-slate-100 border border-slate-700 font-mono text-[11px]"
                />
              </label>
            ))}
          </div>
        </section>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
};
