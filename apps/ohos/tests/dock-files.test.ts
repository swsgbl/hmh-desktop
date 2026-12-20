import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DOCK_TABS, tabAriaLabel, wsNameOf, isAbsPath, parentOf, fsQuery, fsReadQuery, fsRows, fsIsEmpty, fsEmptyKey,
  fsPathLabel, previewHead, previewText, wsOptions, wsCurrentName, wsSwitched, overviewRows, parseWorkspaces, parseFsDir,
} from './dock-files.ts';

const tr = (k: string): string => ({ 'dock.overview': '总览', 'dock.files': '文件', 'dock.tabDiff': '变更', 'dock.tabEvidence': '证据', 'dock.tabLogs': '日志', 'dock.tabRemote': '远程', 'dock.tabRepo': '仓库' } as Record<string, string>)[k] ?? k;

test('D0 页签条: 7 个图标顺序 gauge/folder-open/file-diff/flask/scroll-text/smartphone/git-fork, 无障碍名 = 总览/文件/变更/证据/日志/远程/仓库', () => {
  assert.equal(DOCK_TABS.length, 7);
  assert.deepEqual(DOCK_TABS.map((t) => t.icon), ['gauge', 'folder-open', 'file-diff', 'flask-conical', 'scroll-text', 'smartphone', 'git-fork']);
  assert.deepEqual(DOCK_TABS.map((t) => tabAriaLabel(DOCK_TABS.indexOf(t), tr)), ['总览', '文件', '变更', '证据', '日志', '远程', '仓库']);
  assert.equal(DOCK_TABS[1].filled, true, 'folder-open 选中实心(Windows filled: true)');
  assert.equal(tabAriaLabel(99, tr), '');
});

test('D3 添加工作区: name = 路径末段(Windows App.tsx L504), 绝对路径判定', () => {
  assert.equal(wsNameOf('G:\\hmh-desktop'), 'hmh-desktop');
  assert.equal(wsNameOf('C:\\'), 'C:');
  assert.equal(wsNameOf('/home/u/proj/'), 'proj');
  assert.equal(wsNameOf(''), '');
  assert.equal(isAbsPath('G:\\x'), true);
  assert.equal(isAbsPath('/a/b'), true);
  assert.equal(isAbsPath('\\\\srv\\share'), true);
  assert.equal(isAbsPath('relative\\p'), false);
});

test('D3 上级钮: parentOf 与运行时 dirname 对齐(根的上级 = 空 → 钮禁用)', () => {
  assert.equal(parentOf('G:\\hmh-desktop\\apps'), 'G:\\hmh-desktop');
  assert.equal(parentOf('G:\\hmh-desktop'), 'G:\\');
  assert.equal(parentOf('G:\\'), '');
  assert.equal(parentOf('/a/b/c'), '/a/b');
  assert.equal(parentOf('/a'), '/');
  assert.equal(parentOf('/'), '');
});

test('D3 运行时查询串: /api/fs?files=1&path=…(Windows 主进程 L1118 总是 files=1; 空 path → 盘符根), /api/fs/read?path=…', () => {
  assert.equal(fsQuery(''), '/api/fs?files=1');
  assert.equal(fsQuery('G:\\hmh-desktop'), '/api/fs?files=1&path=G%3A%5Chmh-desktop');
  assert.equal(fsReadQuery('G:\\a b\\c.txt'), '/api/fs/read?path=G%3A%5Ca%20b%5Cc.txt');
});

test('D3 列表: 目录在前文件在后, 空态三态 (空目录 / 加载中 / host 未连接)', () => {
  const data = { path: 'p', segments: [], parent: '', dirs: [{ name: 'd1', path: 'p/d1' }], files: [{ name: 'f1', path: 'p/f1' }] };
  assert.deepEqual(fsRows(data).map((e) => e.name), ['d1', 'f1']);
  assert.equal(fsIsEmpty(data), false);
  assert.equal(fsIsEmpty({ path: 'p', segments: [], parent: '', dirs: [], files: [] }), true);
  assert.equal(fsIsEmpty(null), false);
  assert.equal(fsEmptyKey(null, true), 'dock.loading');
  assert.equal(fsEmptyKey(null, false), 'dock.hostNotConnected');
  assert.equal(fsEmptyKey({ path: 'p', segments: [], parent: '', dirs: [] }, true), 'dock.emptyDir');
  assert.equal(fsEmptyKey(data, true), '');
  assert.equal(fsPathLabel('', '(选择工作区根)'), '(选择工作区根)');
  assert.equal(fsPathLabel('G:\\x', '(选择工作区根)'), 'G:\\x');
});

test('D3 预览: 标题 `${name}(预览,64KB 上限)`, binary → (二进制文件)', () => {
  assert.equal(previewHead('a.ts', '(预览,64KB 上限)'), 'a.ts(预览,64KB 上限)');
  assert.equal(previewText({ text: 'hello', binary: false }, '(二进制文件)'), 'hello');
  assert.equal(previewText({ binary: true }, '(二进制文件)'), '(二进制文件)');
  assert.equal(previewText(null, '(二进制文件)'), '');
});

test('D3 工作区弹出钮: options = items(name), 当前名 = current 的 name; 空表守卫', () => {
  const items = [{ id: 'ws-a', name: 'A', path: 'C:\\a' }, { id: 'ws-b', name: 'B', path: 'C:\\b' }];
  assert.deepEqual(wsOptions(items), [{ id: 'ws-a', name: 'A' }, { id: 'ws-b', name: 'B' }]);
  assert.equal(wsCurrentName('ws-b', items), 'B');
  assert.equal(wsCurrentName('ws-zz', items), 'ws-zz', '未知 id 原样(Windows PopupButton value)');
  assert.equal(wsCurrentName('', items), '');
  assert.deepEqual(wsOptions(null), []);
  assert.deepEqual(wsOptions(undefined as unknown as null), []);
});

test('LOC-3F 切换工作区判定: wsSwitched —— 空串不变 / 同值不变 / 不同值才算切换(FilesPane.onWsCurrent 用它挡掉 AppStorage 同值重写)', () => {
  assert.equal(wsSwitched('', ''), false, '都是空串(未选工作区)不算切换');
  assert.equal(wsSwitched('ws-a', 'ws-a'), false, '同值重写(Sidebar / FilesPane 的 refreshWs)不算切换, 不冲掉正在浏览的子目录');
  assert.equal(wsSwitched('', 'ws-a'), true, '空 → 有 = 切换');
  assert.equal(wsSwitched('ws-a', 'ws-b'), true, '不同工作区 = 切换, 文件页回新工作区根');
  assert.equal(wsSwitched('ws-a', ''), true, '有 → 空(内核清掉了当前工作区)= 切换');
});

test('D2 总览行: 与 Windows OverviewPane 同序 6 行, 当前会话可复制, host 未连接 → —', () => {
  const rows = overviewRows({ hostReady: true, daemonVersion: '0.23.60', mode: 'real', sessionCount: 32, activeSession: 'web-abc', busy: true }, '无数据', '—', '运行中', '空闲', '已连接');
  assert.deepEqual(rows.map((r) => r.k), ['dock.hostState', 'dock.rtVer', 'dock.mode', 'dock.sessCount', 'dock.currentSession', 'dock.runState']);
  assert.deepEqual(rows.map((r) => r.v), ['已连接', '0.23.60', 'real', '32', 'web-abc', '运行中']);
  assert.deepEqual(rows.map((r) => r.copy), [false, false, false, false, true, false]);
  const off = overviewRows({ hostReady: false, daemonVersion: '', mode: '', sessionCount: 0, activeSession: '', busy: false }, '无数据', '—', '运行中', '空闲', '已连接');
  assert.deepEqual(off.map((r) => r.v), ['—', '无数据', '—', '0', '—', '空闲']);
  assert.equal(off[4].copy, false, '无当前会话不显示复制');
});

test('D3 响应守卫: parseWorkspaces / parseFsDir 对 undefined 字段安全(FIX-2 教训)', () => {
  assert.deepEqual(parseWorkspaces(null), { current: '', items: [] });
  const w = parseWorkspaces({ current: 'ws-1', items: [{ id: 'ws-1', name: 'x', path: 'P' }, null, { id: 7 }] });
  assert.equal(w.current, 'ws-1');
  assert.equal(w.items.length, 2);
  assert.deepEqual(w.items[1], { id: '7', name: '', path: '' });
  assert.equal(parseFsDir(null), null);
  assert.equal(parseFsDir('str' as unknown as Record<string, unknown>), null);
  const d = parseFsDir({ path: 'P', parent: 'PP', dirs: undefined, files: [{ name: 'f', path: 'P/f' }] });
  assert.deepEqual(d, { path: 'P', segments: [], parent: 'PP', dirs: [], files: [{ name: 'f', path: 'P/f' }] });
  const d2 = parseFsDir({ dirs: 'nope' });
  assert.equal(d2.dirs.length, 0);
  assert.equal(d2.files, undefined, 'files 缺省不假填空数组(Windows f.data.files ?? [])');
});
