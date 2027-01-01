import type { WorkspaceDto } from './bridge.ts';

/**
 * 「文件」页签重新开始列的地方(POL2):当前工作区的根目录 —— 空路径列的是文件系统根(盘符 / /),要自己一层层点进工作区。
 * 没有工作区(列表还没到 / 当前工作区不在列表里 / 它没有路径)才是空路径(文件系统根)。
 */
export function fsStartPath(ws: { current: string; items: ReadonlyArray<WorkspaceDto> } | null): string {
  if (ws === null) return '';
  return ws.items.find((w) => w.id === ws.current)?.path ?? '';
}
