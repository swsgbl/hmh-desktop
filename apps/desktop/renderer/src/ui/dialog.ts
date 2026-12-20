/**
 * 对话框(命令面板 / 设置 / 快捷键帮助)的焦点礼仪:打开时记住出发元素并聚焦面板,
 * 关闭时把焦点还回去;Tab 在面板内循环(模态面板不该把焦点漏到背后的界面)。
 * Esc 关闭走 layers.ts 的层级栈(各面板自己 useEscapeLayer)。
 */
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';

const FOCUSABLE = ['button', 'input', 'textarea', 'select', 'a[href]'].map((sel) => `${sel}:not([disabled]):not([tabindex="-1"])`).join(', ') + ', [tabindex]:not([tabindex="-1"])';

export function useDialogFocus(ref: RefObject<HTMLElement | null>, open: boolean, initial?: () => HTMLElement | null): void {
  const prev = useRef<HTMLElement | null>(null);
  const initialRef = useRef(initial);
  initialRef.current = initial;
  useEffect(() => {
    if (!open) return;
    prev.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (initialRef.current?.() ?? ref.current)?.focus({ preventScroll: true });
    return () => {
      const el = prev.current;
      if (el !== null && el.isConnected) el.focus({ preventScroll: true });
    };
  }, [open, ref]);
}

/** Tab / Shift+Tab 焦点圈:到头折返。挂在面板的 onKeyDown 上。 */
export function trapTab(e: ReactKeyboardEvent<HTMLElement>): void {
  if (e.key !== 'Tab') return;
  const root = e.currentTarget;
  const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
  if (items.length === 0) return;
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement;
  const outside = active === null || !root.contains(active);
  if (e.shiftKey && (active === first || outside || active === root)) { e.preventDefault(); last.focus({ preventScroll: true }); }
  else if (!e.shiftKey && (active === last || outside)) { e.preventDefault(); first.focus({ preventScroll: true }); }
}
