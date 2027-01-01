/**
 * 会话列表视图模型(纯逻辑,同构 SessionList.ets):工作区分组 + 收藏置顶 + 状态过滤。
 * 蓝本:apps/desktop App.tsx sidebar——
 *   分组:按 workspace(cwd)分组,组头"名称(n 个会话)"可折叠;
 *   收藏:pin 列表,★ 前缀置顶(组内也置顶);
 *   过滤:全部/运行中/已完成/失败。
 */
import { formatLocalTime } from './local-time.ts';

export type StatusFilter = 'all' | 'running' | 'done' | 'failed';

export interface SessionRow {
  id: string;
  title: string;
  workspace: string; // '' = 未记录
  running: boolean;
  failed: boolean; // 末次运行失败(error 事件)
  turns: number;
  pinned: boolean;
  updatedAt: number; // ms epoch,排序用
}

export interface SessionGroup {
  workspace: string; // '' 显示为"未记录工作区"
  collapsed: boolean;
  rows: SessionRow[];
}

export function applyFilter(rows: SessionRow[], f: StatusFilter): SessionRow[] {
  if (f === 'all') return rows;
  if (f === 'running') return rows.filter((r) => r.running);
  if (f === 'done') return rows.filter((r) => !r.running && !r.failed);
  return rows.filter((r) => r.failed && !r.running);
}

/** LOC-3 缺陷 3: 分组 ForEach 键 = 工作区 + 各行(id/标题/时间); ArkUI 同键不重跑 itemGen → 行内容变了键必须变 */
export function groupKey(g: SessionGroup): string {
  const parts: string[] = [];
  for (const r of g.rows) parts.push(r.id + ':' + r.title + ':' + r.updatedAt);
  return g.workspace + '|' + parts.join(';');
}

export function wsGroupName(ws: string): string {
  if (ws === '') return '';
  const parts = ws.split(/[\\/]/).filter((p) => p !== '');
  return parts.length > 0 ? parts[parts.length - 1] : ws;
}

export function rowTime(updatedAt: string): string {
  return formatLocalTime(updatedAt);
}

export function groupByWorkspace(rows: SessionRow[], collapsed: Set<string>, currentWs = ''): SessionGroup[] {
  const byWs = new Map<string, SessionRow[]>();
  for (const r of rows) {
    const key = r.workspace;
    if (!byWs.has(key)) byWs.set(key, []);
    byWs.get(key)!.push(r);
  }
  const groups: SessionGroup[] = [];
  for (const [ws, list] of byWs) {
    // 组内:收藏置顶,其余按 updatedAt 降序。
    list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
    groups.push({ workspace: ws, collapsed: collapsed.has(ws), rows: list });
  }
  // 组间:当前工作区组置顶(Windows App.tsx L962-967), 其余按组内最新 updatedAt 降序。
  groups.sort((a, b) => {
    const ca = a.workspace === currentWs ? 1 : 0;
    const cb = b.workspace === currentWs ? 1 : 0;
    if (ca !== cb) return cb - ca;
    const ta = a.rows.length > 0 ? a.rows[0].updatedAt : 0;
    const tb = b.rows.length > 0 ? b.rows[0].updatedAt : 0;
    return tb - ta;
  });
  return groups;
}

/** FIX-7(Windows App.tsx L547): 新建会话本地占位 id = 'web-' + Date.now().toString(36) */
export function newLocalSessionId(nowMs: number): string {
  return 'web-' + nowMs.toString(36);
}

/** FIX-7(Windows App.tsx L546-556): activeId 以 'web-' 开头且不在服务端列表 → 列表最前面插一行「新会话」(cwd = 当前工作区, 时间 = 现在) */
export function withLocalPlaceholder(rows: SessionRow[], activeId: string, title: string, cwd: string, nowMs: number): SessionRow[] {
  if (!activeId.startsWith('web-')) return rows;
  if (rows.some((r) => r.id === activeId)) return rows;
  return [{ id: activeId, title, workspace: cwd, running: false, failed: false, turns: 0, pinned: false, updatedAt: nowMs }, ...rows];
}

/** 会话列表状态数组的元素(= SessionList.ets 里 withNewSessionRow 操作的 SessionInfo: 服务端会话形状)。
 *  与上面的 SessionRow(分组用的精简视图行)不是同一个接口 —— 两者在 .ets 里本就不同构, 这里分开定义免得互相迁就。 */
export interface NewSessionItem {
  id: string;
  title: string;
  task?: string;
  outcome?: string;
  turns?: number;
  toolUses?: number;
  cwd?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** LOC-3I(Windows App.tsx L538-540 newSession): 新建会话时把「新会话」行插进会话状态数组(与 .ets 同构)。
 *  已有同 id → 原样返回同一引用(不重复); 否则插到最前面, task / outcome 空, turns / toolUses 0, createdAt = updatedAt = nowIso。 */
export function withNewSessionRow<T extends NewSessionItem>(rows: T[], id: string, title: string, cwd: string, nowIso: string): T[] {
  if (rows.some((r) => r.id === id)) return rows;
  const r = { id, title, task: '', outcome: '', turns: 0, toolUses: 0, cwd, createdAt: nowIso, updatedAt: nowIso } as unknown as T;
  return [r, ...rows];
}

/** FIX-21(Windows App.tsx L549 newSession + L1181 sessionCount={sessions.length}): 检查器「会话数」= 侧栏实际显示的行数
 *  = 服务端列表 + 当前本地占位行(有就 +1)。与 SessionList.ets 同源。 */
export function sessCount(serverLen: number, activeId: string, ids: string[]): number {
  const base = serverLen > 0 ? serverLen : 0;
  if (!activeId.startsWith('web-')) { return base; }
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] === activeId) { return base; }
  }
  return base + 1;
}

export function hasLocalPlaceholder(activeId: string, ids: string[]): boolean {
  return activeId.startsWith('web-') && sessCount(0, activeId, ids) === 1;
}

export function toggleGroup(collapsed: Set<string>, ws: string): Set<string> {
  const n = new Set(collapsed);
  if (n.has(ws)) n.delete(ws); else n.add(ws);
  return n;
}

export function wsGroupLabel(ws: string, n: number, noWsTpl = '未记录工作区', unitTpl = '{n} 个会话'): string {
  const name = ws === '' ? noWsTpl : ws;
  return `${name} · ${unitTpl.replace('{n}', n.toString())}`;
}

/** v7 O3-3: 工作区菜单项(Windows App.tsx wsEntries L608-619; 工具栏 ▾ 与侧栏共用)——.ets 镜像 */
export interface WsMenuEntry {
  kind: 'label' | 'item' | 'separator';
  id: string;
  label: string;
  icon: string;
  checked: boolean;
  meta: string;
  /** POL3: 行尾「移除」叉的无障碍文字(空 = 这一行没有叉) */
  removeAria: string;
  /** POL3: 叉照画但禁用(当前工作区) */
  removeOff: boolean;
}

export interface WsInfoT { id: string; name: string; path: string }

/** removeTpl / offTpl 两个都空 = 这个菜单不放「移除」叉(POL3 之前的模样) */
export function wsMenuEntries(items: WsInfoT[], current: string, pickLabel: string, addLabel: string, removeTpl = '', removeOffTpl = ''): WsMenuEntry[] {
  const list: WsMenuEntry[] = [];
  list.push({ kind: 'label', id: 'head', label: pickLabel, icon: '', checked: false, meta: '', removeAria: '', removeOff: false });
  const arr = Array.isArray(items) ? items : [];
  for (const w of arr) {
    const cur = w.id === current;
    list.push({
      kind: 'item', id: 'ws:' + w.id, label: w.name, icon: cur ? 'folder-open' : 'folder', checked: cur, meta: w.path,
      removeAria: removeTpl === '' ? '' : (cur ? removeOffTpl : removeTpl.replace('{n}', w.name)), removeOff: removeTpl !== '' && cur,
    });
  }
  list.push({ kind: 'separator', id: 'sep', label: '', icon: '', checked: false, meta: '', removeAria: '', removeOff: false });
  list.push({ kind: 'item', id: 'add', label: addLabel, icon: 'plus', checked: false, meta: '', removeAria: '', removeOff: false });
  return list;
}

/** POL3: 内核拒删工作区的两条原文 → 词条键; 别的错误返回空串 */
export function wsRemoveErrorKey(msg: string): string {
  const m = msg.toLowerCase();
  if (m.indexOf('active workspace') >= 0) return 'dock.wsRemoveActive';
  if (m.indexOf('at least one workspace') >= 0) return 'dock.wsRemoveLast';
  return '';
}
