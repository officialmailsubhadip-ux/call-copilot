import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { ApiKeys, AppSettings, DEFAULT_SETTINGS } from '../shared/types';

const API_KEY_FIELDS: (keyof ApiKeys)[] = [
  'deepgramApiKey',
  'groqApiKey',
  'geminiApiKey',
  'anthropicApiKey',
];

interface PersistedFile {
  settings: Omit<AppSettings, keyof ApiKeys>;
  encryptedKeys: Partial<Record<keyof ApiKeys, string>>;
  plainFallbackKeys?: Partial<Record<keyof ApiKeys, string>>;
}

function getStorePath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function encryptSecret(value: string): { encrypted?: string; fallback?: string } {
  if (!value) return {};
  if (safeStorage.isEncryptionAvailable()) {
    const buf = safeStorage.encryptString(value);
    return { encrypted: buf.toString('base64') };
  }
  return { fallback: value };
}

function decryptSecret(encrypted?: string, fallback?: string): string {
  if (encrypted && safeStorage.isEncryptionAvailable()) {
    try {
      const buf = Buffer.from(encrypted, 'base64');
      return safeStorage.decryptString(buf);
    } catch {
      // DPAPI master key changed or corrupted entry; return empty so user can re-enter
      return '';
    }
  }
  return fallback ?? '';
}

export function loadSettings(): AppSettings {
  const storePath = getStorePath();
  if (!fs.existsSync(storePath)) {
    return { ...DEFAULT_SETTINGS, hotkeys: { ...DEFAULT_SETTINGS.hotkeys } };
  }

  try {
    const raw = fs.readFileSync(storePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedFile>;
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...(parsed.settings ?? {}),
      hotkeys: {
        ...DEFAULT_SETTINGS.hotkeys,
        ...(parsed.settings?.hotkeys ?? {}),
      },
      deepgramApiKey: '',
      groqApiKey: '',
      geminiApiKey: '',
      anthropicApiKey: '',
    };

    if (merged.geminiModel === 'gemini-2.5-flash' || merged.geminiModel === 'gemini-3.8-flash') {
      merged.geminiModel = 'gemini-flash-lite-latest';
    }

    for (const field of API_KEY_FIELDS) {
      merged[field] = decryptSecret(
        parsed.encryptedKeys?.[field],
        parsed.plainFallbackKeys?.[field]
      );
    }

    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS, hotkeys: { ...DEFAULT_SETTINGS.hotkeys } };
  }
}

export function saveSettings(input: AppSettings): void {
  const storePath = getStorePath();
  fs.mkdirSync(path.dirname(storePath), { recursive: true });

  const encryptedKeys: Partial<Record<keyof ApiKeys, string>> = {};
  const plainFallbackKeys: Partial<Record<keyof ApiKeys, string>> = {};

  for (const field of API_KEY_FIELDS) {
    const res = encryptSecret(input[field]?.trim() ?? '');
    if (res.encrypted) encryptedKeys[field] = res.encrypted;
    if (res.fallback) plainFallbackKeys[field] = res.fallback;
  }

  const {
    deepgramApiKey: _d,
    groqApiKey: _g,
    geminiApiKey: _gm,
    anthropicApiKey: _a,
    ...nonSensitive
  } = input;

  const payload: PersistedFile = {
    settings: nonSensitive,
    encryptedKeys,
    ...(Object.keys(plainFallbackKeys).length > 0 ? { plainFallbackKeys } : {}),
  };

  fs.writeFileSync(storePath, JSON.stringify(payload, null, 2), { encoding: 'utf-8' });
}
