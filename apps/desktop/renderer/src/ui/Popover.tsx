/**
 * 浮层(蓝本 §5.6):圆角 12、玻璃、shadow-lg,150–200ms 淡入 + 缩放;点外部 / Esc 关闭。
 * 装非菜单内容(更新详情等);菜单请用 Menu。经 portal 挂到 <body>。
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useEscapeLayer } from './layers.ts';
import { useFloatingPosition, type Box, type Side } from './position.ts';

export interface PopoverProps {
  anchor: Box | null;
  onClose: () => void;
  label: string;
  align?: Side['align'];
  testId?: string;
  className?: string;
  /** 打开时聚焦的元素;缺省聚焦浮层本身。 */
  initialFocus?: () => HTMLElement | null;
  returnFocusTo?: () => HTMLElement | null;
  children: ReactNode;
}

export function Popover(props: PopoverProps): ReactElement | null {
  const { anchor, onClose } = props;
  // 锚点在打开那一刻定格:窗口滚动 / 缩放时直接关闭,不追随
  const [frozen] = useState<Box | null>(anchor);
  const ref = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const side: Side = { align: props.align ?? 'end', side: 'bottom', offset: 8 };
  const placed = useFloatingPosition(ref, frozen, side);
  useEscapeLayer(true, onClose);

  // 定位完成后再把焦点移进浮层(首帧 visibility:hidden 不可聚焦)
  const focusedOnce = useRef(false);
  useLayoutEffect(() => {
    if (placed === null || focusedOnce.current) return;
    focusedOnce.current = true;
    (props.initialFocus?.() ?? ref.current)?.focus({ preventScroll: true });
  }, [placed]);
  useEffect(() => () => {
    const a = document.activeElement;
    if (a === null || a === document.body || !a.isConnected) propsRef.current.returnFocusTo?.()?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    // 只听 wheel(用户滚动);程序触发的 scroll(聊天流自动滚动)不关浮层
    const onWheel = (e: WheelEvent): void => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return;
      onClose();
    };
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    window.addEventListener('wheel', onWheel, { capture: true, passive: true });
    return () => {
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('wheel', onWheel, true);
    };
  }, [onClose]);

  if (frozen === null) return null;
  const style: CSSProperties = placed === null
    ? { visibility: 'hidden' }
    : {
      left: placed.left,
      top: placed.top,
      maxHeight: Math.min(placed.maxHeight, window.innerHeight * 0.8),
      transformOrigin: `${side.align === 'end' ? 'right' : 'left'} ${placed.above ? 'bottom' : 'top'}`,
    };
  return createPortal(
    <>
      <div className="overlay-backdrop" aria-hidden="true" onPointerDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div ref={ref} role="dialog" aria-label={props.label} data-testid={props.testId} tabIndex={-1} className={`popover${props.className !== undefined ? ` ${props.className}` : ''}`} style={style}>
        {props.children}
      </div>
    </>,
    document.body,
  );
}
