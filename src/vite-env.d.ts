import { ElectronBridge } from '../shared/types';

declare global {
  interface Window {
    electronAPI?: ElectronBridge;
  }
}

export {};
