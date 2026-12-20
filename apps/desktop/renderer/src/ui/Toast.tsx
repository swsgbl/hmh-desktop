/**
 * Toast(蓝本 §5.13):窗内顶部居中、工具栏下方滑入的玻璃胶囊(图标 + 文字 13 + 可选动作),
 * 4s 自动消失,role=status;悬停暂停计时(读屏 / 鼠标用户来得及点动作)。
 * 取代散落各处的状态文字(侧栏 export-hint、provider 提示等)。
 * 全应用一个 <ToastHost>;组件内用 useToast()。
 */
import { createContext, useCallback, useContext, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Icon, type IconName } from '../icons.tsx';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';
export interface ToastOpts {
  text: string;
  kind?: ToastKind;
  /** 动作按钮(点击后 Toast 即消失)。 */
  action?: { label: string; onClick: () => void };
  durationMs?: number;
}
interface ToastItem { id: number; text: string; kind: ToastKind; durationMs: number; leaving: boolean; action?: { label: string; onClick: () => void } | undefined }
export interface ToastApi { toast(opts: ToastOpts): number; dismiss(id: number): void }

const DURATION_MS = 4_000;
const LEAVE_MS = 140;
const MAX_VISIBLE = 3;
const KIND_ICON: Record<ToastKind, IconName> = { info: 'info', success: 'check', warning: 'triangle-alert', error: 'circle-alert' };
const ToastContext = createContext<ToastApi | null>(null);

export function ToastHost({ children }: { children: ReactNode }): ReactElement {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<number, number>());
  const seq = useRef(0);
  const api = useRef<ToastApi>({ toast: () => 0, dismiss: () => undefined });

  const dismiss = useCallback((id: number): void => {
    const t = timers.current.get(id);
    if (t !== undefined) window.clearTimeout(t);
    timers.current.delete(id);
    setItems((prev) => (prev.some((it) => it.id === id && it.leaving) ? prev : prev.map((it) => (it.id === id ? { ...it, leaving: true } : it))));
    window.setTimeout(() => setItems((prev) => prev.filter((it) => it.id !== id)), LEAVE_MS);
  }, []);
  const arm = useCallback((id: number, ms: number): void => {
    const t = timers.current.get(id);
    if (t !== undefined) window.clearTimeout(t);
    timers.current.set(id, window.setTimeout(() => dismiss(id), ms));
  }, [dismiss]);
  const pause = useCallback((id: number): void => {
    const t = timers.current.get(id);
    if (t !== undefined) window.clearTimeout(t);
    timers.current.delete(id);
  }, []);

  api.current = {
    toast: (opts) => {
      const id = ++seq.current;
      const durationMs = opts.durationMs ?? DURATION_MS;
      const item: ToastItem = { id, text: opts.text, kind: opts.kind ?? 'info', durationMs, leaving: false, ...(opts.action !== undefined ? { action: opts.action } : {}) };
      setItems((prev) => [...prev.slice(-(MAX_VISIBLE - 1)), item]);
      arm(id, durationMs);
      return id;
    },
    dismiss,
  };

  return (
    <ToastContext.Provider value={api.current}>
      {children}
      <div className="toast-stack">
        {items.map((it) => (
          <div key={it.id} className={`toast ${it.kind}${it.leaving ? ' leaving' : ''}`} role="status" data-testid="toast" onMouseEnter={() => pause(it.id)} onMouseLeave={() => { if (!it.leaving) arm(it.id, it.durationMs); }}>
            <Icon name={KIND_ICON[it.kind]} />
            <span className="toast-text">{it.text}</span>
            {it.action !== undefined && (
              <button type="button" className="toast-action" onClick={() => { it.action?.onClick(); dismiss(it.id); }}>{it.action.label}</button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (ctx === null) throw new Error('useToast() 必须在 <ToastHost> 内使用');
  return ctx;
}
