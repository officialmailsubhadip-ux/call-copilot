import { globalShortcut } from 'electron';
import { HotkeyAction, HotkeyConfig } from '../shared/types';

export function registerGlobalHotkeys(
  hotkeys: HotkeyConfig,
  onAction: (action: HotkeyAction) => void
): string[] {
  globalShortcut.unregisterAll();
  const failed: string[] = [];

  const bindings: Array<[string, HotkeyAction]> = [
    [hotkeys.toggleOverlay, 'toggle-overlay'],
    [hotkeys.toggleClickThrough, 'toggle-click-through'],
    [hotkeys.cycleMode, 'cycle-mode'],
    [hotkeys.regenerateReply, 'regenerate-reply'],
    [hotkeys.copyReply, 'copy-reply'],
  ];

  for (const [accelerator, action] of bindings) {
    if (!accelerator?.trim()) continue;
    try {
      const ok = globalShortcut.register(accelerator, () => onAction(action));
      if (!ok) failed.push(accelerator);
    } catch {
      failed.push(accelerator);
    }
  }

  return failed;
}

export function unregisterGlobalHotkeys(): void {
  globalShortcut.unregisterAll();
}
