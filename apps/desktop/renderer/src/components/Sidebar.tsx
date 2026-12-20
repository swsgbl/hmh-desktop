/**
 * 侧栏(蓝本 §5.9 / §5.7):玻璃底;顶部搜索框 + 紧凑过滤弹出按钮;工作区行;按工作区分组的会话。
 * 会话行:行高 28;hover 显示操作图标;右键菜单(重命名 / 置顶 / 导出 / 归档 / 移到废纸篓);
 * ↑ ↓ 在行间移动并打开,Enter 打开;重命名是行内输入框。
 */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type RefObject } from 'react';
import type { WorkspaceDto } from '../bridge.ts';
import type { Strings } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { formatLocalTime } from '../local-time.ts';
import { useEscapeLayer } from '../ui/layers.ts';
import { Menu, mi, PopupButton, sep, useMenuTrigger, type MenuEntry } from '../ui/Menu.tsx';
import { pointBox } from '../ui/position.ts';
import { Tip } from '../ui/Tooltip.tsx';
import type { WsMenuApi } from './Toolbar.tsx';

export interface SessionRow { id: string; title: string; task: string; outcome: string; turns: number; toolUses: number; updatedAt: string; cwd: string }
export interface SessionGroup { cwd: string; name: string; items: SessionRow[] }
export type StatusFilter = 'all' | 'running' | 'ok' | 'failed';
export type SessionOp = 'archive' | 'delete';

export interface SidebarProps {
  L: Strings;
  /** 窄窗抽屉未打开时,侧栏在视觉与读屏上都隐藏。 */
  ariaHidden: boolean;
  search: string;
  setSearch: (v: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  statusFilter: StatusFilter;
  setStatusFilter: (v: StatusFilter) => void;
  workspaces: { current: string; items: WorkspaceDto[] } | null;
  wsMenu: WsMenuApi;
  wsEntries: MenuEntry[];
  groups: SessionGroup[];
  collapsed: ReadonlySet<string>;
  toggleGroup: (cwd: string) => void;
  total: number;
  activeId: string;
  open: (id: string) => void;
  pinned: ReadonlySet<string>;
  togglePin: (id: string) => void;
  exportSession: (id: string) => void;
  sessionOp: (id: string, op: SessionOp) => void;
  renamingId: string | null;
  startRename: (id: string) => void;
  commitRename: (id: string, title: string) => void;
  cancelRename: () => void;
  busy: ReadonlySet<string>;
  hasMore: boolean;
  loadMore: () => void;
}

interface CtxState { id: string; x: number; y: number; keyboard: boolean }

/** 行内重命名:回车提交,Esc 取消,失焦提交;只提交一次。 */
function RenameInput({ initial, ariaLabel, ph, onCommit, onCancel }: { initial: string; ariaLabel: string; ph: string; onCommit: (v: string) => void; onCancel: () => void }): ReactElement {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const commit = (v: string): void => { if (done.current) return; done.current = true; onCommit(v); };
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  useEscapeLayer(true, () => { if (done.current) return; done.current = true; onCancel(); });
  return (
    <input
      ref={ref}
      className="session-rename"
      aria-label={ariaLabel}
      placeholder={ph}
      defaultValue={initial}
      maxLength={120}
      spellCheck={false}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); commit(e.currentTarget.value); }
        else if (e.key === 'Escape') { e.preventDefault(); if (done.current) return; done.current = true; onCancel(); }
      }}
      onBlur={(e) => commit(e.currentTarget.value)}
    />
  );
}

export function Sidebar(p: SidebarProps): ReactElement {
  const { L } = p;
  const listRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<HTMLButtonElement>(null);
  const [ctx, setCtx] = useState<CtxState | null>(null);
  const closeCtx = (): void => setCtx(null);
  useEscapeLayer(ctx !== null, closeCtx);
  const wsOpen = p.wsMenu.where === 'sidebar';
  const wsTrigger = useMenuTrigger(wsOpen, (kb) => p.wsMenu.open('sidebar', wsRef.current, kb), p.wsMenu.close);

  const openCtx = (id: string, x: number, y: number, keyboard: boolean): void => setCtx({ id, x, y, keyboard });
  const ctxEntries: MenuEntry[] = ctx === null ? [] : sessionMenuEntries(p, ctx.id);
  const filterOptions: Array<{ value: StatusFilter; label: string }> = [
    { value: 'all', label: L.sidebar.filterAll },
    { value: 'running', label: L.sidebar.filterRunning },
    { value: 'ok', label: L.sidebar.filterDone },
    { value: 'failed', label: L.sidebar.filterFailed },
  ];
  const filterLabel = filterOptions.find((o) => o.value === p.statusFilter)?.label ?? '';
  const wsd = p.workspaces;
  const currentWsName = wsd !== null ? (wsd.items.find((w) => w.id === wsd.current)?.name ?? L.dock.none) : L.dock.loading;

  /** ↑ ↓ 在可见行间移动并打开(跨分组,跳过收起的组);Enter / 空格打开焦点所在行。 */
  const onListKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter' && e.key !== ' ') return;
    if (p.renamingId !== null) return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('.session-item') ?? []);
    if (items.length === 0) return;
    const row = (e.target as HTMLElement).closest<HTMLElement>('.session-row');
    const cur = row === null ? -1 : items.findIndex((it) => row.contains(it));
    const idOf = (el: HTMLElement | undefined): string => el?.closest<HTMLElement>('.session-row')?.dataset.sessionId ?? '';
    if (e.key === 'Enter' || e.key === ' ') {
      if (row === null) return;
      e.preventDefault();
      p.open(row.dataset.sessionId ?? '');
      return;
    }
    e.preventDefault();
    const next = e.key === 'ArrowDown' ? (cur + 1) % items.length : cur <= 0 ? items.length - 1 : cur - 1;
    const el = items[next];
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
    p.open(idOf(el));
  };

  return (
    <aside className="sidebar" aria-label={L.nav.sessions} aria-hidden={p.ariaHidden ? true : undefined}>
      <div className="sidebar-head">
        <div className="search-field">
          <Icon name="search" size={12} />
          <Tip label={L.sidebar.searchTip}>
            <input
              ref={p.searchRef}
              className="session-search"
              type="search"
              placeholder={L.sidebar.searchPlaceholder}
              value={p.search}
              onChange={(e) => p.setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); listRef.current?.querySelector<HTMLElement>('.session-item')?.focus(); } }}
              aria-label={L.sidebar.searchPlaceholder}
            />
          </Tip>
          {p.search !== '' && (
            <Tip label={L.sidebar.clearSearch}>
              <button type="button" className="search-clear" aria-label={L.sidebar.clearSearch} onClick={() => p.setSearch('')}><Icon name="x" size={12} /></button>
            </Tip>
          )}
        </div>
        <PopupFilter L={L} value={p.statusFilter} options={filterOptions} onChange={p.setStatusFilter} tip={L.sidebar.filterTip(filterLabel)} />
      </div>
      {/* 工作区管理栏(切换/添加;runtime 语义=全局 cwd) */}
      <div className="ws-anchor">
        <Tip label={L.sidebar.workspaceBarAria}>
          <button type="button" ref={wsRef} className="workspace-bar" aria-label={L.sidebar.workspaceBarAria} data-testid="workspace-bar" {...wsTrigger}>
            <Icon name="folder" />
            <span className="ws-bar-name">{currentWsName}</span>
            <span className="ws-bar-caret" aria-hidden="true"><Icon name="chevron-down" size={12} /></span>
          </button>
        </Tip>
      </div>
      <div className="session-list" role="list" aria-label={L.sidebar.listAria} ref={listRef} onKeyDown={onListKeyDown}>
        {p.groups.map((g) => {
          const collapsed = p.collapsed.has(g.cwd) && p.search.trim() === '';
          return (
            <div key={g.cwd || '(none)'} className="ws-group" data-testid="ws-group">
              <button
                type="button"
                className="ws-group-head"
                aria-expanded={!collapsed}
                aria-label={L.sidebar.wsGroupAria(g.name, g.items.length)}
                onClick={() => p.toggleGroup(g.cwd)}
              >
                <span className={`ws-group-caret${collapsed ? '' : ' open'}`} aria-hidden="true"><Icon name="chevron-right" size={12} /></span>
                <span className="ws-group-name"><Icon name="folder" size={12} />{g.name}</span>
                <span className="ws-group-count">{L.sidebar.sessionCountUnit(g.items.length)}</span>
              </button>
              {!collapsed && g.items.map((s) => (
                <SessionRowView key={s.id} p={p} s={s} ctxId={ctx?.id ?? null} onCtx={openCtx} />
              ))}
            </div>
          );
        })}
        {p.total === 0 && <div className="empty-hint">{L.sidebar.empty}</div>}
        {p.hasMore && <button type="button" className="btn ghost sm more" onClick={p.loadMore}>{L.sidebar.loadMore}</button>}
      </div>
      {ctx !== null && (
        <Menu
          entries={ctxEntries}
          anchor={pointBox(ctx.x, ctx.y)}
          offset={0}
          label={L.nav.sessions}
          testId="session-menu"
          onClose={closeCtx}
          initialActive={ctx.keyboard}
          returnFocusTo={() => listRef.current?.querySelector<HTMLElement>(`.session-row[data-session-id="${ctx.id.replace(/"/g, '\\"')}"] .session-item`) ?? null}
        />
      )}
      {wsOpen && p.wsMenu.anchor !== null && (
        <Menu entries={p.wsEntries} anchor={p.wsMenu.anchor} label={L.sidebar.wsMenuAria} testId="ws-menu" onClose={p.wsMenu.close} initialActive={p.wsMenu.keyboard} returnFocusTo={() => wsRef.current} />
      )}
    </aside>
  );
}

function sessionMenuEntries(p: SidebarProps, id: string): MenuEntry[] {
  const { L } = p;
  const pinned = p.pinned.has(id);
  return [
    mi({ label: L.sidebar.renameTitle, icon: 'pencil', onSelect: () => p.startRename(id) }),
    mi({ label: pinned ? L.sidebar.unpinTitle : L.sidebar.ctxPin, icon: pinned ? 'star-filled' : 'star', onSelect: () => p.togglePin(id) }),
    mi({ label: L.sidebar.exportTitle, icon: 'download', onSelect: () => p.exportSession(id) }),
    sep(),
    mi({ label: L.sidebar.archiveTitle, icon: 'archive', onSelect: () => p.sessionOp(id, 'archive') }),
    mi({ label: L.sidebar.trashTitle, icon: 'trash', danger: true, onSelect: () => p.sessionOp(id, 'delete') }),
  ];
}

function SessionRowView({ p, s, ctxId, onCtx }: { p: SidebarProps; s: SessionRow; ctxId: string | null; onCtx: (id: string, x: number, y: number, kb: boolean) => void }): ReactElement {
  const { L } = p;
  const active = s.id === p.activeId;
  const pinned = p.pinned.has(s.id);
  const running = p.busy.has(s.id);
  const title = s.title !== '' ? s.title : s.task.slice(0, 40) || s.id;
  const renaming = p.renamingId === s.id;
  return (
    <div
      role="listitem"
      className={`session-row${active ? ' active' : ''}${ctxId === s.id ? ' context' : ''}`}
      data-session-id={s.id}
      onContextMenu={(e) => { e.preventDefault(); onCtx(s.id, e.clientX, e.clientY, false); }}
      onKeyDown={(e) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          onCtx(s.id, r.left + 48, r.top + 8, true);
        }
      }}
    >
      {renaming ? (
        <RenameInput initial={title} ariaLabel={L.sidebar.renameAria(title)} ph={L.sidebar.renamePh} onCommit={(v) => p.commitRename(s.id, v)} onCancel={p.cancelRename} />
      ) : (
        <>
          <button type="button" className="session-item" onClick={() => p.open(s.id)} aria-label={L.sidebar.openAria(title)} aria-current={active ? 'true' : undefined}>
            {pinned && <span className="session-pin" aria-hidden="true"><Icon name="star-filled" size={12} /></span>}
            <span className="session-title">{title}</span>
            <span className="session-time">
              {running
                ? <span className="session-running-dot" role="img" aria-label={L.sidebar.runningTitle} />
                : formatLocalTime(s.updatedAt)}
            </span>
          </button>
          <Tip label={pinned ? L.sidebar.unpinTitle : L.sidebar.pinTitle}>
            <button type="button" className={`session-export act-pin${pinned ? ' pinned' : ''}`} aria-label={pinned ? L.sidebar.unpinAria(s.id) : L.sidebar.pinAria(s.id)} onClick={() => p.togglePin(s.id)}><Icon name={pinned ? 'star-filled' : 'star'} /></button>
          </Tip>
          <Tip label={L.sidebar.exportTitle}>
            <button type="button" className="session-export act-export" aria-label={L.sidebar.exportAria(s.id)} onClick={() => p.exportSession(s.id)}><Icon name="download" /></button>
          </Tip>
          <Tip label={L.sidebar.archiveTitle}>
            <button type="button" className="session-export act-archive" aria-label={L.sidebar.archiveAria(s.id)} onClick={() => p.sessionOp(s.id, 'archive')}><Icon name="archive" /></button>
          </Tip>
          <Tip label={L.sidebar.trashTitle}>
            <button type="button" className="session-export danger act-delete" aria-label={L.sidebar.deleteAria(s.id)} onClick={() => p.sessionOp(s.id, 'delete')}><Icon name="trash" /></button>
          </Tip>
        </>
      )}
    </div>
  );
}

/** 侧栏的紧凑过滤弹出按钮:仅图标(ListFilter),tooltip "过滤:全部";菜单里当前项打勾。 */
function PopupFilter<T extends string>({ L, value, options, onChange, tip }: { L: Strings; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (v: T) => void; tip: string }): ReactElement {
  return <PopupButton ariaLabel={L.sidebar.filterAria} tip={tip} value={value} options={options} onChange={onChange} icon="list-filter" iconOnly testId="status-filter" />;
}
