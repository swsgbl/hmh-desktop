/**
 * 浮层层级(Esc 关闭最上层,蓝本 §8):菜单 / 右键菜单 / 子菜单 / 浮层 / 命令面板 / 设置 /
 * 窄窗抽屉……按打开顺序入栈,Esc 只关最后打开的一层。由 App 根部唯一的 Escape 处理器调用。
 */
import { useEffect, useRef } from 'react';

interface Layer { id: symbol; close: () => void }
const stack: Layer[] = [];

/** 登记一层;返回注销函数(同一层重复注销是空操作)。 */
export function pushLayer(close: () => void): () => void {
  const id = Symbol('layer');
  stack.push({ id, close });
  return () => {
    const i = stack.findIndex((l) => l.id === id);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** 关掉最上层;返回本次是否关了东西(没有则由调用方决定兜底行为,如清空搜索)。 */
export function closeTopLayer(): boolean {
  const top = stack.pop();
  if (top === undefined) return false;
  top.close();
  return true;
}

/** 关掉全部浮层(全局快捷键切换面板 / 聚焦搜索之前调用:与桌面应用一致——快捷键收起菜单并执行)。 */
export function closeAllLayers(): void {
  while (stack.length > 0) closeTopLayer();
}

export function layerCount(): number {
  return stack.length;
}

/** 组件挂载期间按 `open` 登记/注销一层;`close` 始终取最新闭包。 */
export function useEscapeLayer(open: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => (open ? pushLayer(() => closeRef.current()) : undefined), [open]);
}
