/**
 * 命令面板(Ctrl+K,蓝本 §5.13):顶部居中(距顶 20%)、宽 560、圆角 12 的 Spotlight 式面板——
 * 顶部搜索框 + 分组结果(分组标题 subheadline semibold)+ ↑↓ Enter 键盘导航;150ms 淡入缩放。
 * 快捷键帮助(Ctrl+/):同一浮层皮;行 = 说明 + 右侧 kbd 胶囊。
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type RefObject } from 'react';
import type { Strings } from '../i18n.ts';
import { Icon, type IconName } from '../icons.tsx';
import { trapTab, useDialogFocus } from '../ui/dialog.ts';
import { useEscapeLayer } from '../ui/layers.ts';

export type CommandGroup = 'session' | 'inspector' | 'view';
export interface Command { id: string; group: CommandGroup; label: string; icon?: IconName; shortcut?: string; run: () => void }

const GROUP_TITLE: Record<CommandGroup, (c: Strings['cmdk']) => string> = {
  session: (c) => c.groupSession,
  inspector: (c) => c.groupInspector,
  view: (c) => c.groupView,
};

function Overlay({ label, onClose, children, testId }: { label: string; onClose: () => void; children: ReactElement; testId: string }): ReactElement {
  useEscapeLayer(true, onClose);
  return (
    <div className="cmdk-overlay" role="presentation" data-testid={testId} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {children}
    </div>
  );
}

export function CommandPalette({ L, open, onClose, commands }: {
  L: Strings; open: boolean; onClose: () => void; commands: ReadonlyArray<Command>;
}): ReactElement | null {
  const C = L.cmdk;
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  useDialogFocus(panelRef, open, () => inputRef.current);
  const q = query.trim().toLowerCase();
  const hits = useMemo(() => commands.filter((c) => q === '' || c.label.toLowerCase().includes(q)), [commands, q]);
  // 高亮索引与渲染顺序必须是同一个序列:分组按"组在 hits 中首次出现的顺序"排、组内保持原序,
  // 再按同样顺序展开成 ordered——↑↓ 移动的 active 既是渲染序号,也是 Enter 要执行的那一条。
  const sections = useMemo(() => {
    const out: Array<[CommandGroup, string, Command[]]> = [];
    for (const c of hits) {
      let sec = out.find((s) => s[0] === c.group);
      if (sec === undefined) {
        sec = [c.group, GROUP_TITLE[c.group](C), []];
        out.push(sec);
      }
      sec[2].push(c);
    }
    return out;
  }, [hits, C]);
  const ordered = useMemo(() => sections.flatMap((s) => s[2]), [sections]);
  const cursor = Math.min(active, Math.max(0, ordered.length - 1));
  useEffect(() => { setActive(0); }, [q]);
  // 每次打开都是一次全新的搜索:清掉上次的输入与高亮位置(Spotlight 式)
  useEffect(() => { if (open) { setQuery(''); setActive(0); } }, [open]);
  // 键盘移动时让高亮项留在视野内
  useEffect(() => { panelRef.current?.querySelector('.cmdk-item.is-active')?.scrollIntoView({ block: 'nearest' }); }, [cursor, open]);
  if (!open) return null;
  const run = (c: Command | undefined): void => {
    if (c === undefined) return;
    onClose();
    c.run();
  };
  const move = (dir: 1 | -1): void => { if (ordered.length > 0) setActive((a) => (a + dir + ordered.length) % ordered.length); };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    trapTab(e);
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); run(ordered[cursor]); }
  };
  let idx = -1;
  return (
    <Overlay label={C.dialogAria} onClose={onClose} testId="cmdk-overlay">
      <div ref={panelRef} className="cmdk spotlight" role="dialog" aria-label={C.dialogAria} tabIndex={-1} onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <div className="cmdk-search">
          <Icon name="search" />
          <input
            ref={inputRef}
            value={query}
            placeholder={C.placeholder}
            aria-label={C.searchAria}
            onChange={(e) => setQuery(e.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-results"
            aria-autocomplete="list"
          />
          <kbd className="shortcut-key">Esc</kbd>
        </div>
        <div className="cmdk-results" id="cmdk-results" role="listbox" aria-label={C.dialogAria}>
          {hits.length === 0 && <div className="cmdk-empty">{C.noMatches}</div>}
          {sections.map(([g, title, list]) => (
            <div key={g} className="cmdk-group" role="group" aria-label={title}>
              <div className="cmdk-group-title">{title}</div>
              {list.map((c) => {
                const i = ++idx;
                const on = i === cursor;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={on}
                    id={`cmdk-opt-${c.id}`}
                    className={`cmdk-item${on ? ' is-active' : ''}`}
                    data-testid="cmdk-item"
                    data-command={c.id}
                    tabIndex={on ? 0 : -1}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => run(c)}
                  >
                    {c.icon !== undefined && <Icon name={c.icon} />}
                    <span className="cmdk-label">{c.label}</span>
                    {c.shortcut !== undefined && <kbd className="shortcut-key">{c.shortcut}</kbd>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="cmdk-foot">{C.hints}</div>
      </div>
    </Overlay>
  );
}

export function ShortcutsPanel({ L, open, onClose }: { L: Strings; open: boolean; onClose: () => void }): ReactElement | null {
  const ref = useRef<HTMLDivElement>(null);
  useEscapeLayer(open, onClose);
  useDialogFocus(ref, open);
  if (!open) return null;
  return (
    <Overlay label={L.shortcuts.title} onClose={onClose} testId="shortcuts-overlay">
      <div ref={ref} className="cmdk shortcuts" role="dialog" aria-label={L.shortcuts.title} tabIndex={-1} onMouseDown={(e) => e.stopPropagation()} onKeyDown={trapTab} data-testid="shortcuts-panel">
        <div className="cmdk-head">{L.shortcuts.title}</div>
        <div className="shortcut-list">
          {L.shortcuts.items.map((it) => (
            <div key={it.k} className="shortcut-row">
              <span className="shortcut-desc">{it.d}</span>
              <kbd className="shortcut-key">{it.k}</kbd>
            </div>
          ))}
        </div>
      </div>
    </Overlay>
  );
}
