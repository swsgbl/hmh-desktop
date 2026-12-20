/**
 * 系统级小控件:分段控件(§5.2)、开关(§5.4)、图标页签条(§5.10 / §5.13)。
 * 选中态一律"符号 + 位置/底色"双通道,并带 aria-checked / aria-selected。
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Icon, type IconName } from '../icons.tsx';
import { Tip } from './Tooltip.tsx';

/** 分段控件:轨道 fill-secondary;选中段 = 不透明滑块 + 投影(transform 过渡 200ms ease-out)。 */
export function Segmented<T extends string>({ value, options, onChange, ariaLabel, size }: {
  value: T; options: ReadonlyArray<{ value: T; label: ReactNode }>; onChange: (v: T) => void; ariaLabel?: string; size?: 'lg';
}): ReactElement {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = (): void => {
      const el = refs.current[idx];
      if (el !== undefined && el !== null) setThumb({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [idx, options, value]);
  const pickBy = (i: number): void => {
    const o = options[(i + options.length) % options.length];
    if (o !== undefined) onChange(o.value);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    pickBy(idx + dir);
    refs.current[(idx + dir + options.length) % options.length]?.focus({ preventScroll: true });
  };
  return (
    <div className={`seg${size === 'lg' ? ' lg' : ''}`} role="radiogroup" aria-label={ariaLabel} onKeyDown={onKeyDown}>
      {thumb !== null && <span className="seg-thumb" aria-hidden="true" style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }} />}
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={on ? 'on' : undefined}
            ref={(el) => { refs.current[i] = el; }} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** 开关:38×22(小号 32×18);状态读 aria-checked。 */
export function Toggle({ checked, onChange, ariaLabel, disabled, size }: {
  checked: boolean; onChange: (next: boolean) => void; ariaLabel: string; disabled?: boolean; size?: 'sm';
}): ReactElement {
  return (
    <Tip label={ariaLabel} disabled={disabled}>
      <button type="button" role="switch" aria-checked={checked} aria-label={ariaLabel} disabled={disabled} className={`toggle${size === 'sm' ? ' sm' : ''}`} onClick={() => onChange(!checked)} />
    </Tip>
  );
}

export interface IconTab<T extends string> { value: T; label: string; icon: IconName; /** 选中时用实心变体(仅对填充后仍可辨识的图标开启)。 */ filled?: boolean | undefined }

/**
 * 图标页签条:每个页签 36×36 命中区 / 28×24 视觉胶囊;选中项 = accent-fill 胶囊;
 * 页签名走 tooltip 与 aria-label / role=tab(UIVERIFY 断言 aria-selected,不再依赖文字)。
 * itemClassName 是追加在基类 icon-tab 之后的场景类(dock-tab / sheet-tab,测试与场景样式的钩子)。
 */
export function IconTabs<T extends string>({ tabs, value, onChange, ariaLabel, className, itemClassName }: {
  tabs: ReadonlyArray<IconTab<T>>; value: T; onChange: (v: T) => void; ariaLabel: string; className?: string; itemClassName?: string;
}): ReactElement {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const idx = Math.max(0, tabs.findIndex((t) => t.value === value));
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    const next = (idx + dir + tabs.length) % tabs.length;
    const t = tabs[next];
    if (t !== undefined) onChange(t.value);
    refs.current[next]?.focus({ preventScroll: true });
  };
  return (
    <div role="tablist" aria-label={ariaLabel} className={className} onKeyDown={onKeyDown}>
      {tabs.map((t, i) => {
        const on = t.value === value;
        return (
          <Tip key={t.value} label={t.label}>
            <button
              type="button"
              role="tab"
              aria-selected={on}
              aria-label={t.label}
              data-tab={t.value}
              tabIndex={on ? 0 : -1}
              className={`icon-tab${itemClassName !== undefined ? ` ${itemClassName}` : ''}${on ? ' active' : ''}`}
              ref={(el) => { refs.current[i] = el; }}
              onClick={() => onChange(t.value)}
            >
              <Icon name={t.icon} filled={on && t.filled === true} />
            </button>
          </Tip>
        );
      })}
    </div>
  );
}
