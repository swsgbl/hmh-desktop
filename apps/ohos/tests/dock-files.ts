/**
 * v7 O3-4 检查器纯逻辑(与 ArkTS 零依赖, 同构 model/DockFiles.ets)。
 * 基准: Windows Inspector.tsx L17-28(DOCK_TABS)· L150-196(FilesPane)· App.tsx L501-512(addWorkspace name)·
 *       routes/filesystem.ts L125-204(/api/fs?path=)· L257-299(/api/fs/read?path=)。
 */
/** 与 entry/ets/model/Types.ets 同形的 DTO(测试目录自包含, 不跨目录 import) */
export interface FsEntry { name: string; path: string }
export interface FsDirResp { path: string; segments: Array<{ name: string; path: string }>; parent: string; dirs: FsEntry[]; files?: FsEntry[] }
export interface WorkspaceInfo { id: string; name: string; path: string }

/** 7 页签顺序与图标(Windows DOCK_TABS L20-28, 命令面板"上下文:…"同源) */
export const DOCK_TABS: ReadonlyArray<{ value: string; icon: string; labelKey: string; filled?: boolean }> = [
  { value: 'overview', icon: 'gauge', labelKey: 'dock.overview' },
  { value: 'files', icon: 'folder-open', labelKey: 'dock.files', filled: true },
  { value: 'diff', icon: 'file-diff', labelKey: 'dock.tabDiff' },
  { value: 'evidence', icon: 'flask-conical', labelKey: 'dock.tabEvidence' },
  { value: 'logs', icon: 'scroll-text', labelKey: 'dock.tabLogs' },
  { value: 'remote', icon: 'smartphone', labelKey: 'dock.tabRemote' },
  { value: 'repos', icon: 'git-fork', labelKey: 'dock.tabRepo' },
];

/** 页签无障碍名(Windows aria-label = D[t.label]) */
export function tabAriaLabel(idx: number, tr: (k: string) => string): string {
  const t = DOCK_TABS[idx];
  return t === undefined ? '' : tr(t.labelKey);
}

/** 工作区名 = 路径末段(Windows App.tsx L504: path.split(/[\\/]/).filter(Boolean).pop() ?? path) */
export function wsNameOf(path: string): string {
  const segs = path.split(/[\\/]/).filter(Boolean);
  return segs.length > 0 ? segs[segs.length - 1] : path;
}

/** 绝对路径判定(运行时 isAbsolute; Windows 面板不预检, 由服务端 400 → toast) */
export function isAbsPath(p: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('/') || p.startsWith('\\\\');
}

/** 路径上级(与运行时 dirname 语义对齐: 根的上级 = '') */
export function parentOf(path: string): string {
  const sep = path.includes('\\') && !path.includes('/') ? '\\' : '/';
  const body = path.split(sep).filter(Boolean);
  if (body.length === 0) return '';
  const isWinDrive = /^[A-Za-z]:$/.test(body[0]);
  if (body.length === 1) return isWinDrive ? '' : sep;
  if (body.length === 2 && isWinDrive) return body[0] + sep;
  const parent = body.slice(0, -1).join(sep);
  return sep === '/' && path.startsWith('/') ? '/' + parent : parent;
}

/** /api/fs 查询串(Windows electron/main/index.ts L1118: 总是 files=1 = 右栏文件树列文件; 空 path = 盘符根列表) */
export function fsQuery(path: string): string {
  return path === '' ? '/api/fs?files=1' : `/api/fs?files=1&path=${encodeURIComponent(path)}`;
}

/** /api/fs/read 查询串 */
export function fsReadQuery(path: string): string {
  return `/api/fs/read?path=${encodeURIComponent(path)}`;
}

/** 目录在前(Windows 服务端已分组 dirs/files; 客户端只拼接, 不重排) */
export function fsRows(data: FsDirResp | null): FsEntry[] {
  if (data === null) return [];
  const dirs = Array.isArray(data.dirs) ? data.dirs : [];
  const files = Array.isArray(data.files) ? data.files : [];
  return [...dirs, ...files];
}

/** 空目录判定(Windows L154) */
export function fsIsEmpty(data: FsDirResp | null): boolean {
  return data !== null && fsRows(data).length === 0;
}

/** 列表空态文案 key: 空目录 / 加载中 / host 未连接(Windows L184-185) */
export function fsEmptyKey(data: FsDirResp | null, hostReady: boolean): string {
  if (data === null) return hostReady ? 'dock.loading' : 'dock.hostNotConnected';
  return fsIsEmpty(data) ? 'dock.emptyDir' : '';
}

/** 面包屑路径文案: '' → 「(选择工作区根)」(Windows L175) */
export function fsPathLabel(path: string, wsRootLabel: string): string {
  return path === '' ? wsRootLabel : path;
}

/** 预览组标题: `${name}(预览,64KB 上限)`(Windows previewHead) */
export function previewHead(name: string, suffix: string): string {
  return `${name}${suffix}`;
}

/** 预览文案: binary → 「(二进制文件)」, 否则 text(Windows App.tsx L860-864) */
export function previewText(r: { text?: string; binary: boolean } | null, binaryLabel: string): string {
  if (r === null) return '';
  return r.binary ? binaryLabel : (r.text ?? '');
}

/** 工作区弹出钮选项(Windows L160: items.map(w => ({ value: w.id, label: w.name }))) */
export function wsOptions(items: WorkspaceInfo[] | null): Array<{ id: string; name: string }> {
  const src = Array.isArray(items) ? items : [];
  return src.map((w) => ({ id: w.id, name: w.name }));
}

/** 当前工作区名(PopupButton value = ws.current → 显示其 name; 未知 id → 显示 id 本身, 与 Windows 相同) */
export function wsCurrentName(current: string, items: WorkspaceInfo[] | null): string {
  const src = Array.isArray(items) ? items : [];
  const hit = src.find((w) => w.id === current);
  return hit !== undefined ? hit.name : current;
}

/** 当前工作区是否真的换了(LOC-3F, 与 model/DockFiles.ets wsSwitched 同构): AppStorage 同值重写也会触发 @Watch,
 *  且 Sidebar / FilesPane 的 refreshWs 每次刷新都写 wsCurrent —— 只有 id 变了才让文件页回到新工作区根;
 *  同值 / 空串不变时保留用户正在浏览的目录(Windows 只在 useWorkspace / switchWorkspace 成功后 setFsData(null))。 */
export function wsSwitched(prevId: string, nextId: string): boolean {
  return prevId !== nextId;
}

/** 总览行值(Windows OverviewPane L135-143): host / runtime 版本 / 模式 / 会话数 / 当前会话 / 运行状态 */
export interface OverviewInput {
  hostReady: boolean;
  daemonVersion: string;
  mode: string;
  sessionCount: number;
  activeSession: string;
  busy: boolean;
}
export function overviewRows(i: OverviewInput, noData: string, none: string, running: string, idle: string, connected: string): Array<{ k: string; v: string; copy: boolean }> {
  return [
    { k: 'dock.hostState', v: i.hostReady ? connected : '—', copy: false },
    { k: 'dock.rtVer', v: i.daemonVersion !== '' ? i.daemonVersion : noData, copy: false },
    { k: 'dock.mode', v: i.mode !== '' ? i.mode : none, copy: false },
    { k: 'dock.sessCount', v: String(i.sessionCount), copy: false },
    { k: 'dock.currentSession', v: i.activeSession === '' ? none : i.activeSession, copy: i.activeSession !== '' },
    { k: 'dock.runState', v: i.busy ? running : idle, copy: false },
  ];
}

/** 解析 /api/workspaces(与 Sidebar.refreshWs 同构, 守卫 undefined) */
export function parseWorkspaces(o: Record<string, unknown> | null): { current: string; items: WorkspaceInfo[] } {
  if (o === null) return { current: '', items: [] };
  const cur = typeof o['current'] === 'string' ? (o['current'] as string) : '';
  const raw = o['items'];
  const items: WorkspaceInfo[] = [];
  if (Array.isArray(raw)) {
    for (const it of raw as Array<Record<string, unknown>>) {
      if (it === null || typeof it !== 'object') continue;
      items.push({ id: String(it['id'] ?? ''), name: String(it['name'] ?? ''), path: String(it['path'] ?? '') });
    }
  }
  return { current: cur, items };
}

/** 守卫解析 /api/fs 响应(FIX-2 @Prop undefined 教训: 任何字段都可能是 undefined) */
export function parseFsDir(o: Record<string, unknown> | null): FsDirResp | null {
  if (o === null || typeof o !== 'object') return null;
  const entries = (v: unknown): FsEntry[] => {
    const out: FsEntry[] = [];
    if (Array.isArray(v)) {
      for (const e of v as Array<Record<string, unknown>>) {
        if (e !== null && typeof e === 'object') out.push({ name: String(e['name'] ?? ''), path: String(e['path'] ?? '') });
      }
    }
    return out;
  };
  const dirs = entries(o['dirs']);
  const filesRaw = o['files'];
  const base: FsDirResp = {
    path: String(o['path'] ?? ''),
    segments: [],
    parent: typeof o['parent'] === 'string' ? (o['parent'] as string) : '',
    dirs,
  };
  if (filesRaw !== undefined) base.files = entries(filesRaw);
  return base;
}
