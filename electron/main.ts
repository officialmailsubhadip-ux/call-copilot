import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  ipcMain,
  session,
} from 'electron';
import path from 'node:path';
import { AppSettings, HotkeyAction } from '../shared/types';
import { registerGlobalHotkeys, unregisterGlobalHotkeys } from './hotkeys';
import { loadSettings, saveSettings } from './store';

let mainWindow: BrowserWindow | null = null;
let isClickThrough = false;

const isDev = !app.isPackaged;

function createOverlayWindow(settings: AppSettings): BrowserWindow {
  const win = new BrowserWindow({
    width: 460,
    height: 540,
    minWidth: 360,
    minHeight: 340,
    frame: false,
    transparent: true,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // Hide window from Zoom, Google Meet, Teams, OBS, and Windows screen capture
  win.setContentProtection(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setOpacity(Math.min(1, Math.max(0.25, settings.opacity)));

  if (isDev) {
    win.loadURL('http://localhost:5173');
  } else {
    win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  return win;
}

function toggleOverlayVisibility(): boolean {
  if (!mainWindow) return false;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
    return false;
  }
  mainWindow.show();
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  return true;
}

function applyClickThrough(ignore: boolean): void {
  isClickThrough = ignore;
  if (!mainWindow) return;
  mainWindow.setIgnoreMouseEvents(ignore, { forward: true });
  mainWindow.webContents.send('window:click-through-changed', ignore);
}

function handleHotkeyAction(action: HotkeyAction): void {
  if (action === 'toggle-overlay') {
    toggleOverlayVisibility();
    return;
  }
  if (action === 'toggle-click-through') {
    applyClickThrough(!isClickThrough);
    return;
  }
  mainWindow?.webContents.send('hotkey:action', action);
}

function setupDisplayMediaLoopback(): void {
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer
      .getSources({ types: ['screen'] })
      .then((sources) => {
        if (sources.length === 0) {
          callback({});
          return;
        }
        callback({
          video: sources[0],
          audio: 'loopback',
        });
      })
      .catch(() => {
        callback({});
      });
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('settings:get', () => {
    return loadSettings();
  });

  ipcMain.handle('settings:save', (_event, newSettings: AppSettings) => {
    try {
      saveSettings(newSettings);
      if (mainWindow) {
        mainWindow.setOpacity(Math.min(1, Math.max(0.25, newSettings.opacity)));
      }
      const failed = registerGlobalHotkeys(newSettings.hotkeys, handleHotkeyAction);
      if (failed.length > 0) {
        return { ok: true, error: `Could not register hotkeys: ${failed.join(', ')}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to save settings' };
    }
  });

  ipcMain.handle('window:set-click-through', (_event, ignore: boolean) => {
    applyClickThrough(ignore);
  });

  ipcMain.handle('window:set-opacity', (_event, opacity: number) => {
    if (mainWindow) {
      mainWindow.setOpacity(Math.min(1, Math.max(0.25, opacity)));
    }
  });

  ipcMain.handle('window:toggle', () => {
    return toggleOverlayVisibility();
  });

  ipcMain.handle('clipboard:write', (_event, text: string) => {
    clipboard.writeText(text);
  });

  ipcMain.handle('app:platform-info', () => {
    return {
      platform: process.platform,
      contentProtected: true,
    };
  });
}

app.whenReady().then(() => {
  const settings = loadSettings();
  setupDisplayMediaLoopback();
  registerIpcHandlers();
  mainWindow = createOverlayWindow(settings);
  registerGlobalHotkeys(settings.hotkeys, handleHotkeyAction);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createOverlayWindow(loadSettings());
    }
  });
});

app.on('will-quit', () => {
  unregisterGlobalHotkeys();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
