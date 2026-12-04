import { contextBridge, ipcRenderer } from 'electron';
import { AppSettings, ElectronBridge, HotkeyAction } from '../shared/types';

const api: ElectronBridge = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings: AppSettings) => ipcRenderer.invoke('settings:save', settings),
  setClickThrough: (ignore: boolean) => ipcRenderer.invoke('window:set-click-through', ignore),
  setOpacity: (opacity: number) => ipcRenderer.invoke('window:set-opacity', opacity),
  toggleOverlay: () => ipcRenderer.invoke('window:toggle'),
  copyToClipboard: (text: string) => ipcRenderer.invoke('clipboard:write', text),
  getPlatformInfo: () => ipcRenderer.invoke('app:platform-info'),
  onHotkeyAction: (callback: (action: HotkeyAction) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: HotkeyAction) => {
      callback(action);
    };
    ipcRenderer.on('hotkey:action', listener);
    return () => ipcRenderer.removeListener('hotkey:action', listener);
  },
  onClickThroughChanged: (callback: (ignored: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, ignored: boolean) => {
      callback(ignored);
    };
    ipcRenderer.on('window:click-through-changed', listener);
    return () => ipcRenderer.removeListener('window:click-through-changed', listener);
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
