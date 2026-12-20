import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFilter, groupByWorkspace, toggleGroup, groupKey, wsGroupLabel, wsGroupName, rowTime, wsMenuEntries, newLocalSessionId, withLocalPlaceholder, sessCount, hasLocalPlaceholder, withNewSessionRow } from './session-list.ts';

const mk = (over: Partial<Parameters<typeof Object.assign>[0]> = {}): SessionRowT => {
  const base: SessionRowT = {
    id: 's1', title: 't', workspace: '', running: false, failed: false,
    turns: 0, pinned: false, updatedAt: 100,
  };
  return Object.assign(base, over);
};
type SessionRowT = import('./session-list.ts').SessionRow;

test('过滤:running/done/failed', () => {
  const rows = [
    mk({ id: 'a', running: true }),
    mk({ id: 'b', running: false, failed: false }),
    mk({ id: 'c', running: false, failed: true }),
  ];
  assert.deepEqual(applyFilter(rows, 'all').map((r) => r.id), ['a', 'b', 'c']);
  assert.deepEqual(applyFilter(rows, 'running').map((r) => r.id), ['a']);
  assert.deepEqual(applyFilter(rows, 'done').map((r) => r.id), ['b']);
  assert.deepEqual(applyFilter(rows, 'failed').map((r) => r.id), ['c']);
});

test('分组:按工作区;组内收藏置顶+时间降序', () => {
  const rows = [
    mk({ id: 'x1', workspace: 'wsA', updatedAt: 10 }),
    mk({ id: 'pin', workspace: 'wsA', pinned: true, updatedAt: 5 }),
    mk({ id: 'y1', workspace: 'wsB', updatedAt: 99 }),
    mk({ id: 'nows', workspace: '' }),
  ];
  const gs = groupByWorkspace(rows, new Set());
  assert.equal(gs.length, 3);
  // Windows 基准: 无当前工作区时按组内最新 updatedAt → ''组(mk 默认 100) > wsB(99) > wsA(10); 收藏只影响组内顺序
  assert.deepEqual(gs.map((g) => g.workspace), ['', 'wsB', 'wsA']);
  const b = gs.find((g) => g.workspace === 'wsB')!;
  assert.equal(b.rows[0].id, 'y1');
  const a = gs.find((g) => g.workspace === 'wsA')!;
  assert.equal(a.rows[0].id, 'pin'); // 收藏置顶(即使更旧)
  assert.equal(a.rows[1].id, 'x1');
});

test('分组:当前工作区组置顶(Windows App.tsx L962-967), 其余按最新活动; 收藏不再决定组序', () => {
  const rows = [
    mk({ id: 'new', workspace: 'wsNew', updatedAt: 1000 }),
    mk({ id: 'p', workspace: 'wsOld', pinned: true, updatedAt: 1 }),
  ];
  // 无当前工作区: 按最新活动 → wsNew 在前(旧实现"含收藏组优先"与 Windows 不一致, 已改)
  assert.equal(groupByWorkspace(rows, new Set())[0].workspace, 'wsNew');
  // 指定当前工作区 = wsOld → 置顶, 即使它更旧
  assert.equal(groupByWorkspace(rows, new Set(), 'wsOld')[0].workspace, 'wsOld');
  // 折叠参数不受影响
  assert.equal(groupByWorkspace(rows, new Set(['wsOld']), 'wsOld')[0].collapsed, true);
});

test('组名:cwd 末段(Windows App.tsx L959), Windows/Unix 分隔符都认', () => {
  assert.equal(wsGroupName('G:\\hmh-desktop'), 'hmh-desktop');
  assert.equal(wsGroupName('/home/u/proj'), 'proj');
  assert.equal(wsGroupName('C:\\a\\b\\'), 'b');
  assert.equal(wsGroupName('plain'), 'plain');
  assert.equal(wsGroupName(''), '');
});

test('行时间:本机时区的 YYYY-MM-DD HH:MM(LOC-F3a = Windows Sidebar.tsx L249 formatLocalTime; 此前截 ISO 前 16 位, 显示的是 UTC; 固定时区的逐位期望在 local-time.test.ts)', () => {
  // 期望值用另一条路算: 按本机偏移平移后按 UTC 读出来(不走 getHours 那几个本地字段)
  const local = (iso: string) => new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' ');
  assert.equal(rowTime('2026-12-04T08:50:12.345Z'), local('2026-12-04T08:50:12.345Z'));
  assert.equal(rowTime('2026-12-04 08:50:12'), '2026-12-04 08:50');
  assert.equal(rowTime(''), '');
  assert.equal(rowTime('2026-1-4T9:5'), '2026-1-4 9:5'); // 解析不了的串原样截前 16 位, 与 slice+replace 语义一致
});

test('折叠:toggle 双向;折叠集不含的组不折叠', () => {
  let c = new Set<string>();
  c = toggleGroup(c, 'wsA');
  assert.ok(c.has('wsA'));
  c = toggleGroup(c, 'wsA');
  assert.ok(!c.has('wsA'));
  const gs = groupByWorkspace([mk({ workspace: 'wsA' })], new Set(['wsA']));
  assert.equal(gs[0].collapsed, true);
});

test('组标签:未记录工作区命名', () => {
  // O3-12: 与 .ets 一致「名 · N 个会话」(Windows sidebar.sessionCount L45/591), en 模板同 Windows
  assert.equal(wsGroupLabel('', 2), '未记录工作区 · 2 个会话');
  assert.equal(wsGroupLabel('D:\\proj', 1), 'D:\\proj · 1 个会话');
  assert.equal(wsGroupLabel('', 2, 'No workspace recorded', '{n} sessions'), 'No workspace recorded · 2 sessions');
});

// ---- v7 O3-3 续: 工作区菜单与 Windows wsEntries(App.tsx L608-619)逐项一致(工具栏 ▾ 与侧栏共用) ----
test('工作区菜单:顺序 label/工作区/sep/添加, 当前项 folder-open+✓+meta 路径, 无行间分隔', () => {
  const es = wsMenuEntries([
    { id: 'a', name: 'hmh-desktop', path: 'G:/hmh-desktop' },
    { id: 'b', name: 'other', path: 'G:/other' },
  ], 'a', '选择工作区', '添加工作区…');
  assert.deepEqual(es.map((e) => e.kind), ['label', 'item', 'item', 'separator', 'item']);
  assert.equal(es[0].label, '选择工作区');
  assert.deepEqual([es[1].id, es[1].icon, es[1].checked, es[1].meta], ['ws:a', 'folder-open', true, 'G:/hmh-desktop']);
  assert.deepEqual([es[2].id, es[2].icon, es[2].checked, es[2].meta], ['ws:b', 'folder', false, 'G:/other']);
  assert.deepEqual([es[4].id, es[4].label, es[4].icon], ['add', '添加工作区…', 'plus']);
  // 工作区之间没有分隔线(监督者 O3-2 审查)
  assert.equal(es[1].kind === 'separator' || es[2].kind === 'separator', false);
});

test('FIX-7 新建会话本地占位 id = web-<Date.now().toString(36)>(Windows App.tsx L547)', () => {
  assert.equal(newLocalSessionId(0), 'web-0');
  assert.equal(newLocalSessionId(1700000000000), 'web-' + (1700000000000).toString(36));
  assert.match(newLocalSessionId(Date.now()), /^web-[0-9a-z]+$/);
});

test('FIX-7 本地占位行: activeId 为 web- 且不在服务端列表 → 插到最前(cwd=当前工作区); 服务端已有同 id / 非 web- 前缀 → 原样', () => {
  const rows = [mk({ id: 'srv-a', updatedAt: 300 }), mk({ id: 'srv-b', updatedAt: 200 })];
  const out = withLocalPlaceholder(rows, 'web-zz1', '新会话', 'G:/hmh-desktop', 999);
  assert.deepEqual(out.map((r) => r.id), ['web-zz1', 'srv-a', 'srv-b']);
  assert.equal(out[0].title, '新会话');
  assert.equal(out[0].workspace, 'G:/hmh-desktop');
  assert.equal(out[0].updatedAt, 999);
  assert.equal(out[0].running, false);
  // 占位行进入当前工作区组置顶(与 Windows 同: 列表顶部即当前工作区组首行)
  const g = groupByWorkspace(out, new Set(), 'G:/hmh-desktop');
  assert.equal(g[0].workspace, 'G:/hmh-desktop');
  assert.equal(g[0].rows[0].id, 'web-zz1');
  // 服务端已回流同 id → 不是占位, 不重复插
  assert.equal(withLocalPlaceholder(out, 'web-zz1', '新会话', 'x', 1).length, 3);
  // 非本地 id → 原样(同一引用)
  assert.equal(withLocalPlaceholder(rows, 'srv-a', '新会话', 'x', 1), rows);
  assert.equal(withLocalPlaceholder(rows, '', '新会话', 'x', 1), rows);
});

test('工作区菜单:空列表 = 只有标题 + sep + 添加(演示态); 非 undefined 守卫', () => {
  const es = wsMenuEntries([], '', '选择工作区', '添加工作区…');
  assert.deepEqual(es.map((e) => e.id), ['head', 'sep', 'add']);
  const e2 = wsMenuEntries(undefined as unknown as [], '', 'x', 'y');
  assert.equal(e2.length, 3);
});

test('FIX-21 会话数 = 服务端列表 + 当前本地占位行(Windows newSession 插进 sessions, Inspector sessionCount 与分组头同数)', () => {
  const ids = ['a', 'b', 'c'];
  // 无占位: activeId 为服务端 id / 空
  assert.equal(sessCount(3, 'a', ids), 3);
  assert.equal(sessCount(3, '', ids), 3);
  // 占位行存在: activeId 为 web- 且不在列表 → +1
  assert.equal(sessCount(3, 'web-zz1', ids), 4);
  assert.equal(sessCount(0, 'web-zz1', []), 1);
  // 同 id 已在列表(发过消息后服务端建了同名会话)→ 不再加
  assert.equal(sessCount(4, 'web-x', ['a', 'b', 'c', 'web-x']), 4);
  // 防御: 负长度按 0
  assert.equal(sessCount(-1, 'web-zz1', []), 1);
  // 与 withLocalPlaceholder 的行数一致(渲染出的行数 = 会话数)
  const rows = [mk({ id: 'a' }), mk({ id: 'b' }), mk({ id: 'c' })];
  const out = withLocalPlaceholder(rows, 'web-zz1', '新会话', 'x', 1);
  assert.equal(out.length, sessCount(rows.length, 'web-zz1', ids));
  assert.equal(hasLocalPlaceholder('web-zz1', ids), true);
  assert.equal(hasLocalPlaceholder('a', ids), false);
  assert.equal(hasLocalPlaceholder('', ids), false);
  assert.equal(hasLocalPlaceholder('web-x', ['web-x']), false);
});

test('LOC-3 缺陷 3 groupKey: 键随行 id/标题/时间变化(同键不重跑 itemGen → 重命名/时间变必须换键)', () => {
  const g1 = groupByWorkspace([mk({ id: 'a', title: '旧名', updatedAt: 1 })], new Set())[0];
  const g2 = groupByWorkspace([mk({ id: 'a', title: '新名', updatedAt: 1 })], new Set())[0];
  const g3 = groupByWorkspace([mk({ id: 'a', title: '旧名', updatedAt: 2 })], new Set())[0];
  const g4 = groupByWorkspace([mk({ id: 'b', title: '旧名', updatedAt: 1 })], new Set())[0];
  assert.equal(groupKey(g1), groupKey(groupByWorkspace([mk({ id: 'a', title: '旧名', updatedAt: 1 })], new Set())[0])); // 同内容同键
  assert.notEqual(groupKey(g1), groupKey(g2), '重命名 → 键变');
  assert.notEqual(groupKey(g1), groupKey(g3), '时间变 → 键变');
  assert.notEqual(groupKey(g1), groupKey(g4), '行 id 变 → 键变');
  // 工作区不同、行相同 → 键变
  const w1 = groupByWorkspace([mk({ id: 'a', workspace: 'w1' })], new Set())[0];
  const w2 = groupByWorkspace([mk({ id: 'a', workspace: 'w2' })], new Set())[0];
  assert.notEqual(groupKey(w1), groupKey(w2));
});

// ---- LOC-3I(监督者 2026-12-09 20:21–20:31 真机实测): 新建会话发完消息后切到别的会话, 该会话从侧栏整行消失 ----
// 根因: 「新会话」行只在渲染期由 withLocalPlaceholder 合成、随 activeId 走; Windows newSession(App.tsx L538-540)是把这一行
// setSessions 插进会话状态数组的 → 切走以后还在, 下次整表刷新被服务端那一行自然取代。withNewSessionRow = 这一步的同构镜像。
type Item = import('./session-list.ts').NewSessionItem;
const item = (id: string, over: Partial<Item> = {}): Item => Object.assign({ id, title: 't', task: '', outcome: '', turns: 1, toolUses: 2, cwd: '/w', createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z' }, over);

test('LOC-3I 新 id → 「新会话」行插到会话数组最前面, 原有行顺序不变, 入参不被改动', () => {
  const rows = [item('srv-a'), item('srv-b')];
  const out = withNewSessionRow(rows, 'web-abc', '新会话', '/data/local/home/build/hmh-desktop', '2026-12-09T12:21:36.000Z');
  assert.deepEqual(out.map((r) => r.id), ['web-abc', 'srv-a', 'srv-b'], 'new row first, server rows keep order');
  assert.deepEqual(rows.map((r) => r.id), ['srv-a', 'srv-b'], 'input array not mutated');
  assert.notEqual(out, rows, 'returns a new array');
  // 其余服务端行原对象原样带过去
  assert.equal(out[1], rows[0]);
  assert.equal(out[2], rows[1]);
  assert.deepEqual(withNewSessionRow([], 'web-abc', '新会话', '/w', 'now').map((r) => r.id), ['web-abc'], 'empty list → single row');
});

test('LOC-3I 已有同 id → 原样返回同一引用, 不重复插(切回 / 同值重写都安全)', () => {
  const rows = [item('web-abc', { title: '服务端已回流的标题' }), item('srv-a')];
  assert.equal(withNewSessionRow(rows, 'web-abc', '新会话', '/w', 'now'), rows, 'same reference');
  // 已有行的标题不被「新会话」覆盖
  assert.equal(rows[0].title, '服务端已回流的标题');
  // 不在最前面的位置也算已有(线性查找, 不是只看第 0 项)
  const tail = [item('srv-a'), item('web-abc')];
  assert.equal(withNewSessionRow(tail, 'web-abc', '新会话', '/w', 'now'), tail);
});

test('LOC-3I 字段与 Windows newSession 一致: title / cwd / updatedAt=createdAt=nowIso, task·outcome 空, turns·toolUses 0', () => {
  const r = withNewSessionRow([item('srv-a')], 'web-abc', '新会话', '/data/local/home/build/hmh-desktop', '2026-12-09T12:21:36.000Z')[0];
  assert.equal(r.id, 'web-abc');
  assert.equal(r.title, '新会话');
  assert.equal(r.task, '');
  assert.equal(r.outcome, '');
  assert.equal(r.turns, 0);
  assert.equal(r.toolUses, 0);
  assert.equal(r.cwd, '/data/local/home/build/hmh-desktop');
  assert.equal(r.updatedAt, '2026-12-09T12:21:36.000Z');
  assert.equal(r.createdAt, '2026-12-09T12:21:36.000Z');
  // 空标题 / 空 cwd 也照传(无当前工作区时 Windows 是 '' )
  const e = withNewSessionRow([], 'web-x', '', '', '')[0];
  assert.equal(e.title, '');
  assert.equal(e.cwd, '');
});

/** Sidebar.buildRows() 同构: 状态数组元素(SessionInfo 形状, cwd / ISO 时间)→ 视图行(SessionRow 形状, workspace)。
 *  withNewSessionRow 插的是状态数组(只有 cwd, 没有 workspace), 应用里由 buildRows() 映射后才分组渲染。 */
type ViewRow = import('./session-list.ts').SessionRow;
const toView = (s: Item): ViewRow => ({
  id: s.id, title: s.title, task: s.task ?? '', workspace: s.cwd ?? '', running: false, failed: false,
  turns: s.turns ?? 0, pinned: false, updatedAt: Date.parse(s.updatedAt ?? '1970-01-01T00:00:00.000Z'),
});

test('LOC-3I 插完之后 withLocalPlaceholder 不再重复加行(渲染期占位与状态数组里的行只出现一次)', () => {
  const WS = '/data/local/home/build/hmh-desktop';
  const NOW = '2026-12-09T12:21:36.000Z';
  // 服务端旧行: 同一工作区、时间更早(与插入行进同一个当前工作区组)
  const server = [item('srv-a', { cwd: WS, updatedAt: '2026-12-09T00:00:00.000Z' })];
  // 旧路径: 没插进状态数组 → 渲染期合成一行(activeId 换走就没了)
  assert.equal(withLocalPlaceholder(server.map(toView), 'web-abc', '新会话', WS, 1).length, 2);
  // 新路径: 先插进状态数组(状态数组元素是 SessionInfo 形状: 只有 cwd, 没有 workspace)
  const inserted = withNewSessionRow(server, 'web-abc', '新会话', WS, NOW);
  assert.equal(inserted.length, 2);
  assert.equal((inserted[0] as unknown as Record<string, unknown>)['workspace'], undefined, 'state row has no view field workspace');
  assert.equal(inserted[0].cwd, WS);
  // 再过渲染期占位: 同 id 已在 → 不再加行, 行数仍是 2
  assert.equal(withLocalPlaceholder(inserted.map(toView), 'web-abc', '新会话', WS, 1).length, 2);
  assert.equal(inserted.filter((r) => r.id === 'web-abc').length, 1, 'exactly one row with the new id');
  // 会话数也不多算(FIX-21 sessCount: 已在 ids 里 → 不 +1)
  const ids = inserted.map((r) => r.id);
  assert.equal(sessCount(inserted.length, 'web-abc', ids), 2);
  // 切走(activeId 换成服务端 id)后这一行仍在状态数组里 —— 这就是本棒要修的现象
  assert.deepEqual(inserted.map((r) => r.id), ['web-abc', 'srv-a'], 'new-session row persists after switching');
  assert.equal(withLocalPlaceholder(inserted.map(toView), 'srv-a', '新会话', WS, 1).filter((r) => r.id === 'web-abc').length, 1, 'still rendered exactly once');
  // 经 buildRows 式映射后分组: 仍在, 落在当前工作区组, 且排在组首(时间最新)
  const g = groupByWorkspace(inserted.map(toView), new Set(), WS);
  assert.equal(g[0].workspace, WS);
  assert.deepEqual(g[0].rows.map((r) => r.id), ['web-abc', 'srv-a']);
  // 插入行与占位行经映射后的视图字段一致(标题 / 组 / 空会话状态)—— 侧栏上两种来源的「新会话」行长得一样
  const fromInsert = toView(inserted[0]);
  const fromPlaceholder = withLocalPlaceholder(server.map(toView), 'web-abc', '新会话', WS, 1)[0];
  assert.deepEqual(
    [fromInsert.title, fromInsert.workspace, fromInsert.running, fromInsert.pinned],
    [fromPlaceholder.title, fromPlaceholder.workspace, fromPlaceholder.running, fromPlaceholder.pinned],
  );
  // 再执行一次新建(同 id)不重复
  assert.equal(withNewSessionRow(inserted, 'web-abc', '新会话', WS, NOW), inserted);
});

test('LOC-3I 纯函数不认前缀(与 Windows setSessions 一致, 是否只对 web- 插由调用方决定)', () => {
  // 调用方(Sidebar.onActiveChanged)只在 'web-' 时调用; 纯函数本身不认前缀(Windows setSessions 也不认)
  const out = withNewSessionRow([item('srv-a')], 'any-id', 'x', '/w', 'now');
  assert.deepEqual(out.map((r) => r.id), ['any-id', 'srv-a']);
  // 前缀判定仍由调用方负责: 非 web- 的 id 不该走到这里(结构断言见 fix43)
  assert.equal('srv-a'.startsWith('web-'), false);
});
