/**
 * 保存的运行时入口失效、主进程已自动改道时的界面说明(WFIX1)。
 * Toast 是短句、不带路径(启动时一眼读完);失效入口的完整路径放在设置「内核」里。
 */
import type { RuntimeFallbackDto } from './bridge.ts';
import type { Strings } from './i18n.ts';

const TOAST_KEY = { external: 'switchedExternal', bundled: 'switchedBundled', none: 'switchedNone' } as const;

export function runtimeFallbackToast(L: Strings, fb: RuntimeFallbackDto): string {
  return L.runtimeFallback[TOAST_KEY[fb.kind]];
}

export function runtimeFallbackDetail(L: Strings, fb: RuntimeFallbackDto): string {
  return fb.kind === 'none' ? L.runtimeFallback.settingsNoteNone(fb.stale) : L.runtimeFallback.settingsNote(fb.stale);
}
