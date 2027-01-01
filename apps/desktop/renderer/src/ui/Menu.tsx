/**
 * 自绘菜单(蓝本 §5.6 / §5.3):Menu(含右键菜单与子菜单)+ PopupButton。
 *
 * 全部是 renderer 内的 React 组件——应用内不再用 Electron `Menu.popup`(托盘菜单保持原生)。
 * 经 portal 挂到 <body>:脱离工具栏的 app-region: drag 与各栏的 overflow / 层叠上下文。
 * 外观:最小宽 200、内边距 5、项高 22、圆角 5;hover / 键盘选中项 = accent 底 + 白字;
 * 快捷键提示右对齐 secondary;玻璃底 + shadow-md;120ms 淡入 + scale(.98→1)。
 * 键盘:↑ ↓ Home End 移动;Enter / → 进入子菜单或执行;← 回上级;Esc 关最上层(layers.ts)。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '../icons.tsx';
import { useEscapeLayer } from './layers.ts';
import { boxOf, useFloatingPosition, type Box, type Side } from './position.ts';
import { Tip } from './Tooltip.tsx';

/**
 * 行尾的「移除」叉(POL3;工作区菜单用):给了就画在行的最末尾(次要说明之后)。label = 无障碍名;tip = 悬停提示;
 * disabled = 画着但不可点;onRemove = 点了做什么(点了只做这一件事,不算选中这一行)。
 */
export interface MenuRemove { label: string; tip?: string | undefined; disabled?: boolean | undefined; onRemove: () => void }

export interface MenuItemData {
  label: ReactNode;
  icon?: IconName;
  /** 右对齐的快捷键提示(如 "Ctrl+N")。 */
  shortcut?: string;
  /** 右对齐的次要说明(如 provider 名)。 */
  meta?: ReactNode;
  danger?: boolean;
  /** 覆盖可访问名称(入口从独立按钮并入菜单时,原按钮的 aria-label 经此保留)。 */
  ariaLabel?: string;
  /** 出现即视为"勾选菜单":所有项预留勾位,勾为 accent。 */
  checked?: boolean;
  disabled?: boolean;
  /** 执行后不关菜单(菜单内多次操作)。 */
  keepOpen?: boolean;
  onSelect?: () => void;
  remove?: MenuRemove | undefined;
  /** 非空 = 子菜单。 */
  children?: MenuEntry[];
}
export type MenuEntry =
  | { kind: 'separator' }
  | { kind: 'label'; label: ReactNode }
  | ({ kind: 'item' } & MenuItemData);

export const mi = (data: MenuItemData): MenuEntry => ({ kind: 'item', ...data });
export const sep = (): MenuEntry => ({ kind: 'separator' });

const selectable = (e: MenuEntry | undefined): e is { kind: 'item' } & MenuItemData => e !== undefined && e.kind === 'item' && e.disabled !== true;
function nextSelectable(entries: readonly MenuEntry[], from: number | null, dir: 1 | -1): number | null {
  const n = entries.length;
  for (let k = 0; k < n; k++) {
    const i = ((from ?? (dir === 1 ? -1 : 0)) + dir * (k + 1) + n * 2) % n;
    if (selectable(entries[i])) return i;
  }
  return null;
}

interface MenuProps {
  entries: readonly MenuEntry[];
  anchor: Box | null;
  onClose: () => void;
  label: string;
  align?: Side['align'] | undefined;
  side?: Side['side'] | undefined;
  /** 与锚点的间距;右键菜单(光标点)用 0。 */
  offset?: number | undefined;
  testId?: string | undefined;
  className?: string | undefined;
  minWidth?: number | undefined;
  /** 打开即高亮并聚焦第一项(键盘打开)。 */
  initialActive?: boolean | undefined;
  returnFocusTo?: (() => HTMLElement | null) | undefined;
  isSub?: boolean | undefined;
  /** 选中一项后关闭整条菜单链。根菜单缺省 = 自身的 onClose;子菜单由父菜单传入(选子项 = 整个菜单收起)。 */
  closeAll?: (() => void) | undefined;
}

const SUB_OPEN_DELAY_MS = 140;

export function Menu(props: MenuProps): ReactElement | null {
  const { entries, anchor, onClose } = props;
  const isSub = props.isSub === true;
  const rootRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const removeRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasRemove = entries.some((en) => en.kind === 'item' && en.remove !== undefined);
  const [active, setActive] = useState<number | null>(() => (props.initialActive === true ? nextSelectable(entries, null, 1) : null));
  const [sub, setSub] = useState<number | null>(null);
  const [subKeyboard, setSubKeyboard] = useState(false);
  const [subAnchor, setSubAnchor] = useState<Box | null>(null);
  const side: Side = { align: props.align ?? 'start', side: props.side ?? 'bottom', offset: props.offset ?? 6 };
  const placed = useFloatingPosition(rootRef, anchor, side);
  useEscapeLayer(true, onClose);
  const propsRef = useRef(props);
  propsRef.current = props;

  const focusItem = useCallback((i: number | null): void => {
    const el = i === null ? undefined : (itemRefs.current[i] ?? undefined);
    if (el !== undefined) el.focus({ preventScroll: true });
  }, []);

  // 键盘打开:定位完成后再聚焦第一项。首帧菜单是 visibility:hidden(等测量定位),不可聚焦——
  // 此时就 focus() 是空操作,键盘用户会卡在触发按钮上。
  const focusedOnce = useRef(false);
  useLayoutEffect(() => {
    if (props.initialActive !== true || placed === null || focusedOnce.current) return;
    focusedOnce.current = true;
    focusItem(nextSelectable(entries, null, 1));
  }, [entries, focusItem, placed, props.initialActive]);
  useEffect(() => () => {
    // 被动效果的清理跑在 ref 置空之后:只看焦点是否"随菜单一起没了"(已移出文档或落回 body)
    const a = document.activeElement;
    if (a === null || a === document.body || !a.isConnected) propsRef.current.returnFocusTo?.()?.focus({ preventScroll: true });
  }, []);

  // 根菜单:窗口失焦 / 缩放 / 用户在菜单外滚动即关(菜单内部滚动不算)。只听 wheel:聊天流的
  // 自动滚动是程序触发的 scroll 事件,流式输出期间开着菜单不能被它关掉。
  useEffect(() => {
    if (isSub) return;
    const onWheel = (e: WheelEvent): void => {
      if (e.target instanceof Node && rootRef.current?.contains(e.target)) return;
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
  }, [isSub, onClose]);

  const openSub = (i: number, keyboard: boolean): void => {
    const el = itemRefs.current[i];
    if (el === undefined || el === null) return;
    setSubAnchor(boxOf(el.getBoundingClientRect()));
    setSubKeyboard(keyboard);
    setSub(i);
    if (keyboard) setActive(i);
  };
  const closeSub = useCallback((): void => {
    setSub(null);
    setSubAnchor(null);
  }, []);

  // 悬停停留片刻再开子菜单(经过父项时不误开);移到别的项即收起
  useEffect(() => {
    const e = active === null ? undefined : entries[active];
    if (active === null || e === undefined || !selectable(e) || e.children === undefined || e.children.length === 0) {
      setSub(null);
      setSubAnchor(null);
      return;
    }
    const t = window.setTimeout(() => openSub(active, false), SUB_OPEN_DELAY_MS);
    return () => window.clearTimeout(t);
    // openSub 只读 ref;依赖 active/entries 足够
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, entries]);

  const activate = (i: number): void => {
    const en = entries[i];
    if (!selectable(en)) return;
    if (en.children !== undefined && en.children.length > 0) { openSub(i, true); return; }
    en.onSelect?.();
    if (en.keepOpen !== true) (props.closeAll ?? onClose)();
  };
  const removeOf = (i: number): void => {
    const en = entries[i];
    const rm = en?.kind === 'item' ? en.remove : undefined;
    if (en?.kind !== 'item' || rm === undefined || rm.disabled === true) return;
    rm.onRemove();
    if (en.keepOpen !== true) (props.closeAll ?? onClose)();
  };
  /** Tab 的停靠点(文档顺序):每一行的项,后面跟它行尾能点的叉。 */
  const tabStops = (): Array<HTMLElement | null> => entries.flatMap((en, i): Array<HTMLElement | null> => {
    if (!selectable(en)) return [];
    return [itemRefs.current[i] ?? null, en.remove !== undefined && en.remove.disabled !== true ? (removeRefs.current[i] ?? null) : null];
  });

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const cur = active === null ? undefined : entries[active];
    const nav = (target: number | null): void => { setActive(target); focusItem(target); };
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); nav(nextSelectable(entries, active, 1)); break;
      case 'ArrowUp': e.preventDefault(); nav(nextSelectable(entries, active, -1)); break;
      case 'Home': e.preventDefault(); nav(nextSelectable(entries, null, 1)); break;
      case 'End': e.preventDefault(); nav(nextSelectable(entries, null, -1)); break;
      case 'ArrowRight':
        if (cur !== undefined && cur.kind === 'item' && cur.children !== undefined && cur.children.length > 0) { e.preventDefault(); openSub(active!, true); }
        break;
      case 'ArrowLeft':
        if (!isSub) return;
        e.preventDefault();
        onClose();
        break;
      case 'Enter': case ' ':
        // 焦点在行尾的叉上:回车 / 空格是那个按钮自己的事(移除),不走这一行的「选中」
        if (e.target instanceof HTMLElement && e.target.classList.contains('menu-remove')) break;
        e.preventDefault();
        if (active !== null) activate(active);
        break;
      case 'Tab': {
        // 菜单里 Tab 照旧不动;带行尾叉的菜单(工作区)让 Tab 在「行 → 它的叉 → 下一行」之间走:两个都是真按钮,键盘都要走得到
        e.preventDefault();
        if (!hasRemove) break;
        const stops = tabStops();
        const at = stops.findIndex((el) => el !== null && el === e.target);
        (at < 0 ? stops[0] : stops[at + (e.shiftKey ? -1 : 1)])?.focus({ preventScroll: true });
        break;
      }
      default: return;
    }
    // 子菜单里处理过的按键不再冒泡给父菜单(portal 的事件沿 React 树冒泡)
    if (isSub) e.stopPropagation();
  };

  if (anchor === null) return null;
  const hasCheck = entries.some((en) => en.kind === 'item' && en.checked !== undefined);
  const hasIcon = entries.some((en) => en.kind === 'item' && en.icon !== undefined);
  const style: CSSProperties = placed === null
    ? { visibility: 'hidden' }
    : { left: placed.left, top: placed.top, maxHeight: Math.min(placed.maxHeight, window.innerHeight * 0.6), ...(props.minWidth !== undefined ? { minWidth: props.minWidth } : {}) };
  const subEntry = sub === null ? undefined : entries[sub];

  return createPortal(
    <>
      {!isSub && <div className="overlay-backdrop" aria-hidden="true" onPointerDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />}
      <div ref={rootRef} role="menu" aria-label={props.label} data-testid={props.testId} className={`menu${props.className !== undefined ? ` ${props.className}` : ''}`} style={style} onKeyDown={onKeyDown}>
        {entries.map((en, i) => {
          if (en.kind === 'separator') return <div key={i} className="menu-sep" role="separator" />;
          if (en.kind === 'label') return <div key={i} className="menu-label">{en.label}</div>;
          const isSubOpen = sub === i;
          const rm = en.remove;
          const item = (
            <button
              key={i}
              ref={(el) => { itemRefs.current[i] = el; }}
              role="menuitem"
              aria-label={en.ariaLabel}
              tabIndex={-1}
              aria-disabled={en.disabled === true ? true : undefined}
              aria-haspopup={en.children !== undefined && en.children.length > 0 ? 'menu' : undefined}
              aria-expanded={en.children !== undefined && en.children.length > 0 ? isSubOpen : undefined}
              className={`menu-item${active === i && selectable(en) ? ' is-active' : ''}${en.disabled === true ? ' is-disabled' : ''}${en.danger === true ? ' danger' : ''}`}
              onMouseEnter={() => { if (selectable(en)) setActive(i); }}
              onFocus={() => { if (selectable(en)) setActive(i); }}
              onClick={(e) => { e.stopPropagation(); activate(i); }}
            >
              {hasCheck && <span className="menu-check">{en.checked === true && <Icon name="check" size={12} />}</span>}
              {hasIcon && <span className="menu-icon">{en.icon !== undefined && <Icon name={en.icon} />}</span>}
              <span className="menu-text">{en.label}</span>
              <span className="menu-tail">{en.meta !== undefined ? <span className="menu-meta">{en.meta}</span> : null}{en.shortcut !== undefined && <span className="menu-shortcut">{en.shortcut}</span>}</span>
              {en.children !== undefined && en.children.length > 0 && <Icon name="chevron-right" size={12} className="menu-sub-caret" />}
            </button>
          );
          if (rm === undefined) return item;
          // 按钮里不能再放按钮(网页版同一行也是两个并排的真按钮):行尾有叉的行,外面多包一层盒子;别的行与以前一个字不差
          return (
            <div key={i} className="menu-row" role="none">
              {item}
              <Tip label={rm.tip ?? ''}>
                <button
                  type="button"
                  ref={(el) => { removeRefs.current[i] = el; }}
                  className="menu-remove"
                  aria-label={rm.label}
                  disabled={rm.disabled === true}
                  onMouseEnter={() => { if (selectable(en)) setActive(i); }}
                  onFocus={() => { if (selectable(en)) setActive(i); }}
                  onClick={(e) => { e.stopPropagation(); removeOf(i); }}
                >
                  <Icon name="x" size={12} />
                </button>
              </Tip>
            </div>
          );
        })}
        {subEntry !== undefined && subEntry.kind === 'item' && subAnchor !== null && (
          <Menu
            isSub
            entries={subEntry.children ?? []}
            anchor={subAnchor}
            side="right"
            initialActive={subKeyboard}
            label={typeof subEntry.label === 'string' ? subEntry.label : props.label}
            onClose={() => { closeSub(); setActive(sub); focusItem(sub); }}
            closeAll={props.closeAll ?? onClose}
          />
        )}
      </div>
    </>,
    document.body,
  );
}

/** 菜单触发器共用的按钮属性:aria-haspopup / aria-expanded + 键盘 ↓ ↑ 直接打开并高亮首项。 */
export function useMenuTrigger(open: boolean, openMenu: (keyboard: boolean) => void, closeMenu: () => void): {
  'aria-haspopup': 'menu'; 'aria-expanded': boolean; onClick: (e: { detail: number }) => void; onKeyDown: (e: ReactKeyboardEvent<HTMLButtonElement>) => void;
} {
  return {
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    // detail === 0 = 键盘 / 脚本触发的 click:已打开则收起(可切换),未打开按键盘方式打开并高亮首项
    onClick: (e) => (open ? closeMenu() : openMenu(e.detail === 0)),
    onKeyDown: (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openMenu(true); }
    },
  };
}

export interface PopupOption<T extends string> { value: T; label: string; remove?: MenuRemove | undefined }

/**
 * 弹出按钮(蓝本 §5.3,替换全部原生 <select>):外观同 bordered 按钮,文字 + ChevronsUpDown,
 * 菜单里当前项前打勾(勾为 accent)。iconOnly = 只留图标(侧栏的紧凑过滤按钮)。
 * onOpen = 菜单每次打开时先做一件事(工作区弹出钮借此重拉一次列表);选项带 remove = 行尾画「移除」叉。
 */
export function PopupButton<T extends string>({ ariaLabel, tip, value, options, onChange, icon, iconOnly, disabled, testId, align, onOpen }: {
  ariaLabel: string; tip?: string; value: T; options: readonly PopupOption<T>[]; onChange: (v: T) => void;
  icon?: IconName; iconOnly?: boolean; disabled?: boolean; testId?: string; align?: Side['align']; onOpen?: (() => void) | undefined;
}): ReactElement {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<Box | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const openMenu = (kb: boolean): void => {
    if (triggerRef.current === null) return;
    setKeyboard(kb);
    setAnchor(boxOf(triggerRef.current.getBoundingClientRect()));
    onOpen?.();
  };
  const closeMenu = useCallback((): void => setAnchor(null), []);
  const trigger = useMenuTrigger(anchor !== null, openMenu, closeMenu);
  const current = options.find((o) => o.value === value);
  return (
    <>
      <Tip label={tip ?? (iconOnly === true ? `${ariaLabel}:${current?.label ?? ''}` : ariaLabel)} disabled={disabled}>
        <button
          ref={triggerRef}
          type="button"
          className={`pop-up${iconOnly === true ? ' icon-only' : ''}`}
          data-testid={testId}
          aria-label={iconOnly === true && current !== undefined ? `${ariaLabel}:${current.label}` : ariaLabel}
          disabled={disabled}
          {...trigger}
        >
          {icon !== undefined && <Icon name={icon} />}
          {iconOnly !== true && <span className="pop-up-text">{current?.label ?? ''}</span>}
          {iconOnly !== true && <Icon name="chevrons-up-down" size={12} />}
        </button>
      </Tip>
      {anchor !== null && (
        <Menu
          entries={options.map((o) => mi({ label: o.label, checked: o.value === value, onSelect: () => onChange(o.value), ...(o.remove !== undefined ? { remove: o.remove } : {}) }))}
          anchor={anchor}
          align={align}
          onClose={closeMenu}
          initialActive={keyboard}
          returnFocusTo={() => triggerRef.current}
          label={ariaLabel}
          testId={testId !== undefined ? `${testId}-menu` : undefined}
        />
      )}
    </>
  );
}
