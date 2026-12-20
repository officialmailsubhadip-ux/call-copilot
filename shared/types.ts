export type ReplyMode = 'short' | 'casual' | 'polite' | 'custom';
export type SttProvider = 'deepgram' | 'groq';
export type LlmProvider = 'gemini' | 'claude';
export type MaxLengthOption = 'short' | 'standard' | 'detailed';
export type AudioSourceMode = 'loopback' | 'mic';

export interface HotkeyConfig {
  toggleOverlay: string;
  toggleClickThrough: string;
  cycleMode: string;
  regenerateReply: string;
  copyReply: string;
}

export interface ApiKeys {
  deepgramApiKey: string;
  groqApiKey: string;
  geminiApiKey: string;
  anthropicApiKey: string;
}

export interface AppSettings extends ApiKeys {
  sttProvider: SttProvider;
  llmProvider: LlmProvider;
  geminiModel: string;
  claudeModel: string;
  sourceLanguage: string; // 'auto' or ISO-639-1 ('bn', 'hi', 'en', etc.)
  targetLanguage: string; // e.g. 'English', 'Bengali', 'Hindi'
  replyLanguage: string;  // e.g. 'English', 'Bengali', 'Hindi'
  replyMode: ReplyMode;
  maxLength: MaxLengthOption;
  customInstruction: string;
  resumeContext: string; // User's CV / Resume / Job profile context
  audioSource: AudioSourceMode;
  micDeviceId: string;
  opacity: number;
  hotkeys: HotkeyConfig;
}

export const DEFAULT_SETTINGS: AppSettings = {
  sttProvider: 'deepgram',
  llmProvider: 'gemini',
  geminiModel: 'gemini-flash-lite-latest',
  claudeModel: 'claude-3-5-haiku-latest',
  sourceLanguage: 'auto',
  targetLanguage: 'English',
  replyLanguage: 'English',
  replyMode: 'polite',
  maxLength: 'standard',
  customInstruction: '',
  resumeContext: '',
  audioSource: 'loopback',
  micDeviceId: 'default',
  opacity: 0.92,
  hotkeys: {
    toggleOverlay: 'CommandOrControl+Shift+H',
    toggleClickThrough: 'CommandOrControl+Shift+C',
    cycleMode: 'CommandOrControl+Shift+M',
    regenerateReply: 'CommandOrControl+Shift+R',
    copyReply: 'CommandOrControl+Shift+Y',
  },
  deepgramApiKey: '',
  groqApiKey: '',
  geminiApiKey: '',
  anthropicApiKey: '',
};

export type HotkeyAction =
  | 'toggle-overlay'
  | 'toggle-click-through'
  | 'cycle-mode'
  | 'regenerate-reply'
  | 'copy-reply';

export interface TranscriptEntry {
  id: string;
  originalText: string;
  translatedText: string;
  suggestedReply?: string;
  detectedLanguage?: string;
  timestamp: number;
}

export interface ElectronBridge {
  getSettings: () => Promise<AppSettings>;
  saveSettings: (settings: AppSettings) => Promise<{ ok: boolean; error?: string }>;
  setClickThrough: (ignore: boolean) => Promise<void>;
  setOpacity: (opacity: number) => Promise<void>;
  toggleOverlay: () => Promise<boolean>;
  copyToClipboard: (text: string) => Promise<void>;
  onHotkeyAction: (callback: (action: HotkeyAction) => void) => () => void;
  onClickThroughChanged: (callback: (ignored: boolean) => void) => () => void;
  getPlatformInfo: () => Promise<{ platform: string; contentProtected: boolean }>;
}
