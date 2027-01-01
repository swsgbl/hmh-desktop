/**
 * 浮层定位(蓝本 §5.6):锚点下方对齐展开,视口内自动翻转(下方放不下 → 上方),
 * 始终整体留在视口内。纯函数,便于单测;useFloatingPosition 负责测量与重算。
 */
import { useLayoutEffect, useState, type RefObject } from 'react';

export interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number }
export interface Side { align: 'start' | 'end' | 'center'; side: 'bottom' | 'top' | 'right'; offset: number }
export interface Placed { left: number; top: number; maxHeight: number; above: boolean }
export interface Viewport { width: number; height: number }

export const DEFAULT_SIDE: Side = { align: 'start', side: 'bottom', offset: 6 };
const MARGIN = 8;

export function boxOf(rect: DOMRect): Box {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
}

/** 光标点锚点(右键菜单):左上角落在光标处。 */
export function pointBox(x: number, y: number): Box {
  return { left: x, top: y, right: x, bottom: y, width: 0, height: 0 };
}

export function placeFloating(anchor: Box, width: number, height: number, side: Side, vp: Viewport): Placed {
  const o = side.offset;
  let left = side.align === 'end' ? anchor.right - width : side.align === 'center' ? (anchor.left + anchor.right) / 2 - width : anchor.left;
  let top = anchor.bottom + o;
  let above = false;
  if (side.side === 'top') {
    top = anchor.top - o - height;
    above = true;
  } else if (side.side === 'right') {
    left = anchor.right - 4;
    top = anchor.top - 5;
    if (left + width > vp.width - MARGIN) left = anchor.left - width + 4;
  } else if (top + height > vp.height - MARGIN && anchor.top - o - height >= MARGIN) {
    top = anchor.top - o - height;
    above = true;
  }
  return {
    left: Math.max(MARGIN, Math.min(left, vp.width - MARGIN - width)),
    top: Math.max(MARGIN, Math.min(top, vp.height - MARGIN)),
    maxHeight: vp.height - MARGIN - Math.max(MARGIN, Math.min(top, vp.height - MARGIN)),
    above,
  };
}

/** 测量自身尺寸后定位;首帧(layout effect,绘制前)即就位,不闪。窗口缩放时重算;内容变了、尺寸跟着变时也重算
 *  (工作区菜单打开时会重拉一次列表,换进来的名字可能长得多 —— 只在挂载时量一次的话,长出来的那截会伸出窗口)。 */
export function useFloatingPosition(ref: RefObject<HTMLElement | null>, anchor: Box | null, side: Side): Placed | null {
  const [placed, setPlaced] = useState<Placed | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (anchor === null || el === null) return;
    const measure = (): void => setPlaced(placeFloating(anchor, el.offsetWidth, el.offsetHeight, side, { width: window.innerWidth, height: window.innerHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref, anchor, side.align, side.side, side.offset]);
  return placed;
}
