import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommands, filterCmds, groupCmds, flattenSections, moveCursor, clampCursor, shortcutRows, resolveHotkey,
  LayerStack, moveListCursor, dockIcon, KEY, DOCK_TAB_IDS,
} from './cmdk.ts';

// Windows i18n.ts zh L255-273(cmdk) / L446-462(shortcuts)原文
const zh: Record<string, string> = {
  'cmdk.newSession': '新建会话', 'cmdk.ctx': '上下文:{t}', 'cmdk.stopTask': '停止当前任务',
  'cmdk.toggleSidebar': '显示 / 隐藏侧栏', 'cmdk.toggleInspector': '显示 / 隐藏检查器', 'cmdk.openSettings': '打开设置', 'cmdk.openShortcuts': '键盘快捷键',
  'cmdk.groupSession': '会话', 'cmdk.groupView': '视图', 'cmdk.groupInspector': '检查器',
  'dock.overview': '总览', 'dock.files': '文件', 'dock.tabDiff': '变更', 'dock.tabEvidence': '证据', 'dock.tabLogs': '日志', 'dock.tabRemote': '远程', 'dock.tabRepo': '仓库',
  'sc.palette': '命令面板', 'sc.newSession': '新建会话', 'sc.settings': '设置(Ctrl + Shift + P 同)', 'sc.toggleSidebar': '显示 / 隐藏侧栏',
  'sc.toggleInspector': '显示 / 隐藏检查器', 'sc.search': '搜索会话', 'sc.help': '快捷键帮助', 'sc.nav': '会话列表 / 菜单导航',
  'sc.send': '发送(或注入运行中任务)', 'sc.newline': '换行', 'sc.sendNewline': '换行模式下的发送', 'sc.esc': '关闭最上层浮层 / 菜单',
};
const L = (k: string): string => zh[k] ?? k;
const dockLabel = (t: string): string => L('dock.' + (t === 'diff' ? 'tabDiff' : t === 'evidence' ? 'tabEvidence' : t === 'logs' ? 'tabLogs' : t === 'remote' ? 'tabRemote' : t === 'repos' ? 'tabRepo' : t));
const cmds = buildCommands(L, dockLabel);

test('F4 命令表: 13 条, 顺序与分组 = Windows App.tsx L945-953(会话 2 / 视图 4 / 检查器 7)', () => {
  assert.equal(cmds.length, 13);
  assert.deepEqual(cmds.slice(0, 6).map((c) => c.id), ['new-session', 'stop', 'toggle-sidebar', 'toggle-inspector', 'open-settings', 'open-shortcuts']);
  assert.deepEqual(cmds.slice(6).map((c) => c.id), DOCK_TAB_IDS.map((t) => 'tab:' + t));
  assert.deepEqual(cmds.map((c) => c.group), ['session', 'session', 'view', 'view', 'view', 'view', 'inspector', 'inspector', 'inspector', 'inspector', 'inspector', 'inspector', 'inspector']);
  assert.deepEqual(cmds.slice(0, 6).map((c) => c.shortcut), ['Ctrl+N', '', 'Ctrl+B', 'Ctrl+Alt+I', 'Ctrl+,', 'Ctrl+/'], '停止当前任务无快捷键');
  assert.deepEqual(cmds.slice(6).map((c) => c.label), ['上下文:总览', '上下文:文件', '上下文:变更', '上下文:证据', '上下文:日志', '上下文:远程', '上下文:仓库']);
  assert.deepEqual(cmds.slice(0, 6).map((c) => c.icon), ['square-pen', 'square', 'panel-left', 'panel-right', 'settings', 'keyboard']);
  assert.equal(dockIcon('nope'), 'circle', '未知页签兜底');
});

test('F4 过滤: 空 / 全空格 = 全量; 否则 label 小写包含(Windows L40); 命中为空 → 空态', () => {
  assert.equal(filterCmds(cmds, '').length, 13);
  assert.equal(filterCmds(cmds, '   ').length, 13);
  const hit = filterCmds(cmds, '侧栏');
  assert.deepEqual(hit.map((c) => c.id), ['toggle-sidebar']);
  assert.deepEqual(filterCmds(cmds, ' 上下文:日 ').map((c) => c.id), ['tab:logs'], '首尾空格修剪');
  assert.deepEqual(filterCmds(cmds, 'zzz'), []);
});

test('F4 分组: 按命中序首现分组, 组内保序; 展平顺序 = 渲染顺序(Windows L43-56)', () => {
  const secs = groupCmds(cmds, (g) => L(g === 'session' ? 'cmdk.groupSession' : g === 'inspector' ? 'cmdk.groupInspector' : 'cmdk.groupView'));
  assert.deepEqual(secs.map((s) => s.title), ['会话', '视图', '检查器']);
  assert.deepEqual(secs.map((s) => s.items.length), [2, 4, 7]);
  // 命中序首现: hits 中检查器项先于视图项 → 检查器组在前(组序随命中序, 不固定)
  const mixed = [cmds[7], cmds[4], cmds[0], cmds[8]];
  const ms = groupCmds(mixed, (g) => g);
  assert.deepEqual(ms.map((s) => s.group), ['inspector', 'view', 'session']);
  assert.deepEqual(flattenSections(ms).map((c) => c.id), ['tab:files', 'tab:diff', 'open-settings', 'new-session']);
  assert.deepEqual(groupCmds([], (g) => g), []);
});

test('F4 光标: 环绕(首↑→尾 / 尾↓→首), n=0 不动; clamp 到范围内(Windows L56/L68)', () => {
  assert.equal(moveCursor(0, -1, 13), 12);
  assert.equal(moveCursor(12, 1, 13), 0);
  assert.equal(moveCursor(3, 1, 13), 4);
  assert.equal(moveCursor(0, 1, 0), 0, '空列表不动');
  assert.equal(clampCursor(5, 13), 5);
  assert.equal(clampCursor(20, 13), 12, '超界 → 尾');
  assert.equal(clampCursor(3, 0), 0);
});

test('F5 快捷键面板: 12 条, 键串与说明 = Windows i18n.ts L450-461 逐字', () => {
  const rows = shortcutRows(L);
  assert.deepEqual(rows.map((r) => r.k), ['Ctrl + K', 'Ctrl + N', 'Ctrl + ,', 'Ctrl + B', 'Ctrl + Alt + I', 'Ctrl + F', 'Ctrl + /',
    '↑ ↓ Enter', 'Enter', 'Shift + Enter', 'Ctrl + Enter', 'Esc']);
  assert.deepEqual(rows.map((r) => r.d), ['命令面板', '新建会话', '设置(Ctrl + Shift + P 同)', '显示 / 隐藏侧栏', '显示 / 隐藏检查器', '搜索会话', '快捷键帮助',
    '会话列表 / 菜单导航', '发送(或注入运行中任务)', '换行', '换行模式下的发送', '关闭最上层浮层 / 菜单']);
});

test('I 全局快捷键判定(Windows App.tsx L716-737): 无 Ctrl → none; Alt 仅 i; Shift 仅 p; 其余 k , / n b f', () => {
  assert.equal(resolveHotkey(KEY.K, false, false, false), 'none', '纯字母 K 不触发');
  assert.equal(resolveHotkey(KEY.ESC, false, false, false), 'none', 'Esc 不走快捷键表(层栈处理)');
  assert.equal(resolveHotkey(KEY.K, true, false, false), 'palette');
  assert.equal(resolveHotkey(KEY.SLASH, true, false, false), 'shortcuts');
  assert.equal(resolveHotkey(KEY.COMMA, true, false, false), 'settings');
  assert.equal(resolveHotkey(KEY.N, true, false, false), 'new');
  assert.equal(resolveHotkey(KEY.B, true, false, false), 'sidebar');
  assert.equal(resolveHotkey(KEY.F, true, false, false), 'search');
  assert.equal(resolveHotkey(KEY.I, true, true, false), 'inspector', 'Ctrl+Alt+I');
  assert.equal(resolveHotkey(KEY.I, true, false, false), 'none', 'Ctrl+I 不触发');
  assert.equal(resolveHotkey(KEY.I, true, true, true), 'none', 'Ctrl+Alt+Shift+I 不触发(Windows 无 shift)');
  assert.equal(resolveHotkey(KEY.K, true, true, false), 'none', 'Alt 时只认 i');
  assert.equal(resolveHotkey(KEY.P, true, false, true), 'settings', 'Ctrl+Shift+P = 设置');
  assert.equal(resolveHotkey(KEY.K, true, false, true), 'none', 'Shift 时只认 p');
  assert.equal(resolveHotkey(KEY.A, true, false, false), 'none');
});

test('Esc 层栈(Windows ui/layers.ts L11-31): 后开先关; 重复 push 忽略; remove 中段; popAll 栈顶先; 空栈 pop = \'\'', () => {
  const s = new LayerStack();
  assert.equal(s.pop(), '');
  s.push(''); // 空 id 忽略
  assert.equal(s.count(), 0);
  s.push('settings'); s.push('cmdk'); s.push('shortcuts');
  assert.equal(s.count(), 3);
  s.push('cmdk'); // 重复忽略
  assert.equal(s.count(), 3);
  assert.equal(s.pop(), 'shortcuts', '后开先关');
  assert.equal(s.pop(), 'cmdk');
  assert.equal(s.pop(), 'settings');
  assert.equal(s.pop(), '');
  s.push('a'); s.push('b'); s.push('c');
  s.remove('b');
  assert.equal(s.pop(), 'c');
  assert.equal(s.pop(), 'a');
  s.push('x'); s.push('y'); s.push('z');
  assert.deepEqual(s.popAll(), ['z', 'y', 'x'], '全部关闭, 栈顶先');
  assert.equal(s.count(), 0);
  assert.equal(s.has('x'), false);
  assert.equal(s.peek(0), '', '越界安全');
});

test('C10 侧栏列表导航(Windows Sidebar.tsx L103-123): 可见行间环绕; 无当前行 ↓ 首 ↑ 尾; 空表不动', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.equal(moveListCursor('b', ids, 1), 'c');
  assert.equal(moveListCursor('b', ids, -1), 'a');
  assert.equal(moveListCursor('a', ids, -1), 'd', '首行 ↑ → 尾行(环绕)');
  assert.equal(moveListCursor('d', ids, 1), 'a', '尾行 ↓ → 首行(环绕)');
  assert.equal(moveListCursor('zz', ids, 1), 'a', '无当前行 ↓ → 首行');
  assert.equal(moveListCursor('zz', ids, -1), 'd', '无当前行 ↑ → 尾行');
  assert.equal(moveListCursor('b', [], 1), 'b', '空表不动');
  assert.equal(moveListCursor('', ids, 1), 'a');
});
