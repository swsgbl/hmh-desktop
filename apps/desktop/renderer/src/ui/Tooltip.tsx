/**
 * Tooltip(macOS help tag,蓝本 §5.6):延迟 600ms;圆角 6 小胶囊;11px;玻璃底。
 *
 * `<Tip label="…">` 包住触发元素,不引入额外 DOM 节点(cloneElement 注入鼠标/焦点事件),
 * 以免破坏 `.titlebar button`、flex 子项等既有选择器与布局。键盘聚焦(:focus-visible)时
 * 立即出现。可访问名仍由元素自身的 aria-label 提供,tooltip 只是可视提示——它取代的是原生
 * `title=` 提示(蓝本 §10 反模式)。全应用同一时刻只有一个 tooltip(TooltipHost 单例)。
 */
import { cloneElement, createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type FocusEvent as ReactFocusEvent, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { boxOf, type Box } from './position.ts';

const DELAY_MS = 600;
/** 显示期间多久看一眼锚点元素还在不在文档里。 */
const WATCH_MS = 300;
const BELOW = { align: 'center', side: 'bottom', offset: 6 } as const;
const ABOVE = { align: 'center', side: 'top', offset: 6 } as const;

/** `retire(el)`:只有正显示着的提示条挂在 el 上才收起(Tip 卸载时用,别的元素的提示条不动)。 */
interface HostApi { schedule(label: string, el: HTMLElement): void; showNow(label: string, el: HTMLElement): void; hide(): void; retire(el: HTMLElement | null): void }
const TipContext = createContext<HostApi | null>(null);

type El = HTMLElement;
interface TipChildProps {
  onMouseEnter?: (e: ReactMouseEvent<El>) => void;
  onMouseLeave?: (e: ReactMouseEvent<El>) => void;
  onFocus?: (e: ReactFocusEvent<El>) => void;
  onBlur?: (e: ReactFocusEvent<El>) => void;
}

export function TooltipHost({ children }: { children: ReactNode }): ReactElement {
  const [tip, setTip] = useState<{ label: string; anchor: Box } | null>(null);
  const timer = useRef<number | null>(null);
  /** 提示条正挂着的那个元素。 */
  const anchorEl = useRef<El | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const clear = useCallback((): void => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const hide = useCallback((): void => {
    clear();
    anchorEl.current = null;
    setTip(null);
  }, [clear]);
  const show = useCallback((label: string, el: El): void => {
    clear();
    if (!el.isConnected) return;
    anchorEl.current = el;
    setTip({ label, anchor: boxOf(el.getBoundingClientRect()) });
  }, [clear]);
  const schedule = useCallback((label: string, el: El): void => {
    clear();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      show(label, el);
    }, DELAY_MS);
  }, [clear, show]);
  const showNow = show;
  const retire = useCallback((el: El | null): void => {
    if (el !== null && anchorEl.current === el) hide();
  }, [hide]);
  const api = useRef<HostApi>({ schedule, showNow, hide, retire });
  api.current = { schedule, showNow, hide, retire };

  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    setSize({ width: el.offsetWidth, height: el.offsetHeight });
  }, [tip]);

  // 元素被卸载时不会再有 mouseleave / blur(关掉设置面板、切页签):显示期间盯着锚点还在不在文档里,不在就收起
  const active = tip !== null;
  useEffect(() => {
    if (!active) return;
    const watch = window.setInterval(() => {
      const el = anchorEl.current;
      if (el === null || !el.isConnected) hide();
    }, WATCH_MS);
    return () => window.clearInterval(watch);
  }, [active, hide]);

  // 任何点击 / 按键 / 滚动 / 失焦 / 缩放都收起(与 macOS help tag 一致)
  useEffect(() => {
    if (!active) return;
    const opts: AddEventListenerOptions = { capture: true };
    const off = (): void => api.current.hide();
    window.addEventListener('mousedown', off, opts);
    window.addEventListener('keydown', off, opts);
    window.addEventListener('scroll', off, opts);
    window.addEventListener('resize', off);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('mousedown', off, opts);
      window.removeEventListener('keydown', off, opts);
      window.removeEventListener('scroll', off, opts);
      window.removeEventListener('resize', off);
      window.removeEventListener('blur', off);
    };
  }, [active]);

  const vp = { width: window.innerWidth, height: window.innerHeight };
  const fitsBelow = tip === null || tip.anchor.bottom + BELOW.offset + size.height <= vp.height - 8;
  const side = fitsBelow ? BELOW : ABOVE;
  const left = Math.max(8, Math.min(side.align === 'center' ? (tip?.anchor.left ?? 0) + ((tip?.anchor.width ?? 0) - size.width) / 2 : 0, vp.width - 8 - size.width));
  const top = tip === null ? 0 : side.side === 'bottom' ? tip.anchor.bottom + side.offset : tip.anchor.top - side.offset - size.height;
  const style = tip === null ? { visibility: 'hidden' as const } : { left, top };

  return (
    <TipContext.Provider value={api.current}>
      {children}
      {createPortal(<span ref={ref} className="tooltip" role="tooltip" style={style}>{tip?.label}</span>, document.body)}
    </TipContext.Provider>
  );
}

export function Tip({ label, children, disabled }: { label: string; children: ReactElement<TipChildProps>; disabled?: boolean | undefined }): ReactElement {
  const host = useContext(TipContext);
  const mine = useRef<El | null>(null);
  // 卸载时收起挂在自己身上的提示条。宿主的接口对象每次重画都是新的,这里经 ref 取,免得重画一次就被当成卸载
  const hostRef = useRef(host);
  hostRef.current = host;
  useEffect(() => () => hostRef.current?.retire(mine.current), []);
  if (host === null || disabled === true || label === '') return children;
  const p = children.props;
  return cloneElement(children, {
    onMouseEnter: (e: ReactMouseEvent<El>): void => { p.onMouseEnter?.(e); mine.current = e.currentTarget; host.schedule(label, e.currentTarget); },
    onMouseLeave: (e: ReactMouseEvent<El>): void => { p.onMouseLeave?.(e); host.hide(); },
    onFocus: (e: ReactFocusEvent<El>): void => { p.onFocus?.(e); mine.current = e.currentTarget; if (e.target.matches(':focus-visible')) host.showNow(label, e.currentTarget); },
    onBlur: (e: ReactFocusEvent<El>): void => { p.onBlur?.(e); host.hide(); },
  });
}
