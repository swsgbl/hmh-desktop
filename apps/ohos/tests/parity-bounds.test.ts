import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  SIZE_ROLES, EXEMPT, DEFERRED, deferredOf, alignItems, compareBounds, formatDiff, exemptReason, parityBounds, summaryLine, listSurfaces, wizardShiftOnly,
} from '../../../scripts/parity-bounds.mjs';

const it = (role: string, name: string, bounds: number[]) => ({ role, name, bounds });
const doc = (regions: { id: string; items: ReturnType<typeof it>[] }[]) => ({ platform: 'x', theme: 'light', viewport: { w: 1160, h: 696 }, regions });

test('SIZE_ROLES 只含按钮类,Text / heading / group 不在其中', () => {
  for (const r of ['button', 'tab', 'menuitem', 'textbox', 'switch', 'option', 'combobox']) assert.ok(SIZE_ROLES.has(r), r);
  for (const r of ['text', 'heading', 'group', 'list', 'img']) assert.ok(!SIZE_ROLES.has(r), r);
});

test('alignItems 按 (role, name) 出现顺序配对;同名重复不串位', () => {
  const w = [it('menuitem', 'A', [0, 0, 1, 1]), it('menuitem', 'B', [0, 1, 1, 1]), it('menuitem', 'A', [0, 2, 1, 1]), it('menuitem', 'C', [0, 3, 1, 1])];
  const o = [it('menuitem', 'A', [0, 0, 1, 1]), it('menuitem', 'B', [0, 9, 1, 1]), it('menuitem', 'A', [0, 8, 1, 1]), it('menuitem', 'X', [0, 7, 1, 1])];
  const p = alignItems(w, o);
  assert.deepEqual(p.map((x) => [x.wi, x.oi]), [[0, 0], [1, 1], [2, 2]]);
  // 角色不同不算同名;名字空白折叠后相同算同名
  assert.equal(alignItems([it('text', 'a  b', [0, 0, 0, 0])], [it('button', 'a b', [0, 0, 0, 0])]).length, 0);
  assert.equal(alignItems([it('text', 'a  b', [0, 0, 0, 0])], [it('text', ' a b ', [0, 0, 0, 0])]).length, 1);
});

test('compareBounds: 非按钮类只比 x/y,按钮类再比 w/h;容差边界为闭区间', () => {
  assert.equal(compareBounds([10, 20, 50, 14], [14, 16, 400, 40], 'text', 4), null);      // text: Δx4 Δy-4 在容差内,w/h 噪声忽略
  assert.deepEqual(compareBounds([10, 20, 50, 14], [15, 20, 50, 14], 'text', 4), { dx: 5, dy: 0, dw: 0, dh: 0, fields: 'xy' });
  assert.equal(compareBounds([10, 20, 50, 14], [10, 20, 54, 18], 'button', 4), null);     // 按钮类: Δw4 Δh4 在容差内
  const d = compareBounds([10, 20, 50, 14], [10, 20, 45, 19], 'menuitem', 4);
  assert.deepEqual([d?.dx, d?.dy, d?.dw, d?.dh, d?.fields], [0, 0, -5, 5, 'xywh']);
});

test('formatDiff: 差值符号与字段随角色变化;名字截到 20 字', () => {
  const line = formatDiff('menu-more', { w: it('menuitem', '新建会话'.repeat(10), [815, 55, 190, 22]), o: it('menuitem', '新建会话'.repeat(10), [686, 62, 188, 22]) }, { dx: -129, dy: 7, dw: -2, dh: 0, fields: 'xywh' });
  assert.ok(line.startsWith('region=menu-more [menuitem] 新建会话新建会话新建会话新建会话新建会话  win [815,55,190,22]'));
  assert.ok(line.includes('Δx-129 Δy7 Δw-2 Δh0'));
  assert.ok(!line.includes('新建会话新建会话新建会话新建会话新建会话新建会话'), '名字截到 20 字');
  const xy = formatDiff('r', { w: it('text', 'abc', [1, 2, 3, 4]), o: it('text', 'abc', [5, 2, 3, 4]) }, { dx: 4, dy: 0, dw: 0, dh: 0, fields: 'xy' });
  assert.ok(xy.endsWith('Δx4 Δy0') && !xy.includes('Δw'));
});

test('exemptReason: D-1 工具栏右组 / 数据差异豁免,其它不豁免', () => {
  const pair = (role: string, name: string, wb: number[], ob: number[]) => ({ w: it(role, name, wb), o: it(role, name, ob) });
  const d1 = formatDiff('toolbar', pair('button', '更多', [974, 8, 36, 36], [1114, 8, 36, 36]), { dx: 140, dy: 0, dw: 0, dh: 0, fields: 'xywh' });
  assert.ok(exemptReason(d1, pair('button', '更多', [974, 8, 36, 36], [1114, 8, 36, 36])).includes('D-1'));
  // 右组按钮但偏移不大 → 不豁免(尺寸差要修);左组 → 不豁免
  assert.equal(exemptReason(d1, pair('button', '更多', [974, 8, 36, 36], [980, 8, 30, 36])), '');
  const left = formatDiff('toolbar', pair('button', '新建会话', [52, 12, 92, 28], [44, 12, 91, 28]), { dx: -8, dy: 0, dw: -1, dh: 0, fields: 'xywh' });
  assert.equal(exemptReason(left, pair('button', '新建会话', [52, 12, 92, 28], [44, 12, 91, 28])), '');
  const stream = formatDiff('stream', pair('text', 'x', [0, 0, 1, 1], [9, 9, 1, 1]), { dx: 9, dy: 9, dw: 0, dh: 0, fields: 'xy' });
  // O3-17: stream 豁免只在两端条目名序列不同时成立(parityBounds 传 streamMismatch)
  assert.ok(exemptReason(stream, { ...pair('text', 'x', [0, 0, 1, 1], [9, 9, 1, 1]), streamMismatch: true }).includes('数据差异'));
  assert.equal(exemptReason(stream, pair('text', 'x', [0, 0, 1, 1], [9, 9, 1, 1])), '', '同一会话的 stream 必须真比, 不豁免');
  assert.ok(EXEMPT.length >= 3);
});

test('O3-17: stream 两端条目名序列一致(同一会话)时超差必须报出; 序列不同(demo 空态)才豁免', () => {
  const mk = (names: string[], xs: number[]) => doc([{ id: 'stream', items: names.map((n, i) => it('text', n, [xs[i], 100, 10, 10])) }]);
  const w = mk(['给代码块加一个拷贝按钮', '改动已完成,小结如下:'], [597, 288]);
  const same = parityBounds({ ...w, fileName: 'main-light-windows.json' }, mk(['给代码块加一个拷贝按钮', '改动已完成,小结如下:'], [605, 280]), 4);
  assert.equal(same.ok, false, '同一会话: Δx8 / Δx-8 要报');
  assert.equal(same.diffs.length, 2, '两条都超差');
  assert.ok(same.diffs.every((d) => d.reason === ''), same.diffs.map((d) => d.reason).join('|'));
  const diff = parityBounds({ ...w, fileName: 'main-light-windows.json' }, mk(['开始新会话', '新建一个会话,或从左侧选择'], [477, 452]), 4);
  assert.equal(diff.ok, true, '空态对会话 = 数据差异, 豁免');
  assert.ok(diff.diffs.every((d) => d.reason.includes('数据差异')));
  // 全部在容差内 → 无论如何 PASS
  const okDoc = mk(['给代码块加一个拷贝按钮', '改动已完成,小结如下:'], [598, 288]);
  assert.equal(parityBounds({ ...w, fileName: 'main-light-windows.json' }, okDoc, 4).ok, true);
});

test('parityBounds: 只遍历 Windows 区域;缺区域记一条;全部超差都豁免 → ok', () => {
  const w = doc([{ id: 'toolbar', items: [it('button', '更多', [974, 8, 36, 36]), it('button', '新建会话', [52, 12, 92, 28])] }, { id: 'missing', items: [it('text', 'x', [0, 0, 1, 1])] }]);
  const o = doc([{ id: 'toolbar', items: [it('button', '更多', [1114, 8, 36, 36]), it('button', '新建会话', [52, 12, 92, 28])] }, { id: 'extra', items: [] }]);
  const r = parityBounds({ ...w, fileName: 'main-light-windows.json' }, o, 4);
  assert.equal(r.tag, 'main-light');
  assert.equal(r.total, 2);
  assert.equal(r.same, 1);
  assert.equal(r.diffs.length, 2);              // 1 条豁免(更多)+ 1 条缺区域
  assert.equal(r.ok, false);                    // 缺区域没有豁免 → FAIL
  const r2 = parityBounds({ ...doc([w.regions[0]]), fileName: 'main-light-windows.json' }, doc([{ id: 'toolbar', items: o.regions[0].items }]), 4);
  assert.equal(r2.ok, true, '全部超差都被 D-1 豁免 → PASS');
});

test('summaryLine 与 listSurfaces: 汇总带 PASS/FAIL;只列两端都有文件的界面', () => {
  const r = { tag: 'toast-light', diffs: [{ line: 'l1', region: 'toast', reason: 'x' }], same: 3, total: 4, ok: true };
  assert.equal(summaryLine(r), 'BOUNDS toast-light: 3/4 在 ±容差内, 超差 0 (豁免 1) → PASS');
  const r2 = { ...r, ok: false, diffs: [{ line: 'l1', region: 'toast', reason: '' }] };
  assert.equal(summaryLine(r2), 'BOUNDS toast-light: 3/4 在 ±容差内, 超差 1 → FAIL');
  const list = listSurfaces('evidence/parity');
  assert.ok(list.includes('main-light') && list.includes('toast-light'));
  assert.ok(!list.some((s) => s.endsWith('-en') || s.includes('dark')));
});

test('O3-17: main 取证状态对齐后, 工具栏标题组(会话操作 / 演示模式 / 标题文字)不再豁免, 超差必须报; 其他工具栏按钮同样报', () => {
  const line = (name: string) => `region=toolbar [button] ${name}  win [214,16,20,20] ohos [273,16,20,20] Δx59 Δy0 Δw0 Δh0`;
  const item = { w: { role: 'button', bounds: [214, 16, 20, 20] }, o: { bounds: [273, 16, 20, 20] } };
  // 旧豁免「标题文字不同把居中按钮推开」已移除: parity-dump --open 让 main 与 Windows 同状态, 实测 Δx ≤ 1
  assert.equal(exemptReason(line('会话操作'), item), '', '会话操作钮超差必须报出');
  assert.equal(exemptReason(line('演示模式'), item), '', '演示模式钮超差必须报出');
  assert.equal(exemptReason(line('新建会话'), item), '');
  // 标题 Text 的 x 差按通用规则(text 角色仅 y 对齐)豁免 —— 两端标题组居中方式不同, 不是回归
  const titleLine = `region=toolbar [text] 新会话  win [174,19,36,15] ohos [230,19,36,15] Δx56 Δy0`;
  assert.ok(exemptReason(titleLine, { w: { role: 'text', bounds: [174, 19, 36, 15] }, o: { bounds: [230, 19, 36, 15] } }).includes('text 角色'));
  // 但标题 text 的 y 超差必须报(y 是真位置)
  const titleY = `region=toolbar [text] 新会话  win [174,19,36,15] ohos [174,30,36,15] Δx0 Δy11`;
  assert.equal(exemptReason(titleY, { w: { role: 'text', bounds: [174, 19, 36, 15] }, o: { bounds: [174, 30, 36, 15] } }), '');
  // 侧栏(FIX-33 收窄): 组标题「N 个会话」不再豁免(两端同位 [6,130,252,24]); 预置会话行只豁免 Δy, x/宽/高超差必须报; 工作区行 demo-workspace 真比
  const sbRow = (ox: number, oy: number, ow: number, name = '新会话 2026-12-04 00:18') => ({
    line: `region=sidebar [button] ${name}  win [16,154,190,28] ohos [${ox},${oy},${ow},28] Δx${ox - 16} Δy${oy - 154} Δw${ow - 190} Δh0`,
    item: { w: { role: 'button', bounds: [16, 154, 190, 28] }, o: { bounds: [ox, oy, ow, 28] }, d: { dx: ox - 16, dy: oy - 154, dw: ow - 190, dh: 0, fields: 'xywh' } },
  });
  assert.ok(exemptReason(sbRow(16, 403, 190).line, sbRow(16, 403, 190).item).includes('预置会话'), '同名行只差 Δy(预置会话数不同)= 豁免');
  assert.equal(exemptReason(sbRow(13, 403, 248).line, sbRow(13, 403, 248).item), '', 'x / 宽超差(旧整行豁免盖住的真差)必须报');
  const grp = { w: { role: 'button', bounds: [6, 130, 252, 24] }, o: { bounds: [8, 351, 248, 24] }, d: { dx: 2, dy: 221, dw: -4, dh: 0, fields: 'xywh' } };
  assert.equal(exemptReason('region=sidebar [button] demo 1 个会话  win [6,130,252,24] ohos [8,351,248,24] Δx2 Δy221 Δw-4 Δh0', grp), '', '组标题「N 个会话」不再豁免(FIX-33 前列表居中的真缺陷被它盖住)');
  assert.equal(exemptReason(sbRow(16, 403, 190, 'demo-workspace').line, sbRow(16, 403, 190, 'demo-workspace').item), '', '工作区行真比');
});

test('O3-17 豁免: text 角色 y 一致且 |Δx| ≥ 20 = 对齐方式不同(x 差小的是真留白差, 不豁免)', () => {
  const mk = (wx: number, ox: number, wy = 675, oy = 676) => ({
    line: `region=composer [text] 脚注  win [${wx},${wy},129,12] ohos [${ox},${oy},504,14]`,
    item: { w: { role: 'text', bounds: [wx, wy, 129, 12] }, o: { bounds: [ox, oy, 504, 14] } },
  });
  const far = mk(467, 280);
  assert.ok(exemptReason(far.line, far.item).includes('对齐方式'));
  const near = mk(817, 812, 104, 104);
  assert.equal(exemptReason(near.line, near.item), '');
  const offY = mk(467, 280, 675, 690);
  assert.equal(exemptReason(offY.line, offY.item), '');
  const btn = { w: { role: 'button', bounds: [467, 675, 129, 28] }, o: { bounds: [280, 676, 504, 28] } };
  assert.equal(exemptReason(`region=composer [button] 发送  win [467,675,129,28] ohos [280,676,504,28] Δx-187 Δy1`, btn), '');
});

test('真实证据: toast-light 在 ±4px 内;main-light 的工具栏左组 Δx-8 必须报出且不豁免', () => {
  const D = 'evidence/parity/';
  const load = (f: string) => ({ ...JSON.parse(readFileSync(D + f, 'utf8')), fileName: f });
  const toast = parityBounds(load('toast-light-windows.json'), load('ohos-toast-light.json'), 4);
  assert.equal(toast.ok, true, toast.diffs.map((d) => d.line).join('\n'));
  const main = parityBounds(load('main-light-windows.json'), load('ohos-main-light.json'), 4);
  const left = main.diffs.find((d) => d.line.includes('region=toolbar [button] 新建会话'));
  if (left) assert.equal(left.reason, '');
  assert.ok(main.diffs.some((d) => d.reason.includes('D-1')));
});

test('O3-17 豁免: 命令面板 / 快捷键面板的选项 Δw ≤ 6 = Windows 结果区滚动条占位; 其它区域 / 超过 6 / 位置也偏 的仍报', () => {
  const mk = (region: string, wb: number[], ob: number[], role = 'option') => ({
    line: `region=${region} [${role}] 新建会话 Ctrl+N  win [${wb}] ohos [${ob}]`,
    item: { w: { role, bounds: wb }, o: { bounds: ob }, region, d: compareBounds(wb, ob, role, 4) },
  });
  const ok = mk('palette', [306, 216, 541, 30], [307, 216, 546, 30]);
  assert.ok(exemptReason(ok.line, ok.item).includes('滚动条'));
  assert.ok(exemptReason(mk('shortcuts', [306, 216, 541, 30], [306, 216, 546, 30]).line, mk('shortcuts', [306, 216, 541, 30], [306, 216, 546, 30]).item).includes('滚动条'));
  // 其它区域同样的 Δw5 不是滚动条(没有 overflow 滚动区) → 报
  const other = mk('menu', [306, 216, 541, 30], [307, 216, 546, 30]);
  assert.equal(exemptReason(other.line, other.item), '');
  // Δw 7 超过滚动条宽度 → 报
  const wide = mk('palette', [306, 216, 541, 30], [307, 216, 548, 30]);
  assert.equal(exemptReason(wide.line, wide.item), '');
  // 位置也偏(Δy 8) → 不是纯滚动条占位 → 报
  const moved = mk('palette', [306, 216, 541, 30], [307, 224, 546, 30]);
  assert.equal(exemptReason(moved.line, moved.item), '');
  // 调用方形态(无 d / region)不触发
  assert.equal(exemptReason(ok.line, { w: ok.item.w, o: ok.item.o }), '');
});

test('O3-17 豁免: 命令面板 group 条目 = 标题 Text 口径差; 结果区底缘裁切(Δh<0 且 >-10); text 外框含内边距(Δy 一致且 |Δx|<=12)', () => {
  const mk = (region: string, role: string, name: string, wb: number[], ob: number[]) => ({
    line: `region=${region} [${role}] ${name}  win [${wb}] ohos [${ob}]`,
    item: { w: { role, name, bounds: wb }, o: { role, name, bounds: ob }, region, d: compareBounds(wb, ob, role, 4) },
  });
  const grp = mk('palette', 'group', '会话', [306, 191, 541, 85], [307, 200, 546, 17]);
  assert.ok(exemptReason(grp.line, grp.item).includes('组容器'));
  // 选项被裁: Δh -8, 其它一致 → 豁免; 裁太多(Δh -12) → 报
  assert.ok(exemptReason(mk('palette', 'option', '上下文:变更', [306, 506, 541, 30], [307, 507, 546, 22]).line, mk('palette', 'option', '上下文:变更', [306, 506, 541, 30], [307, 507, 546, 22]).item).includes('裁切'));
  assert.equal(exemptReason(mk('palette', 'option', 'x', [306, 506, 541, 30], [307, 507, 546, 18]).line, mk('palette', 'option', 'x', [306, 506, 541, 30], [307, 507, 546, 18]).item), '');
  // text 外框含 padding: Δy 1 Δx -7 → 豁免; Δx -13 超过 12 → 报; Δy 偏 11 → 报
  const t1 = mk('palette', 'text', '会话', [314, 199, 22, 14], [307, 200, 546, 17]);
  assert.ok(exemptReason(t1.line, t1.item).includes('内边距'));
  const t2 = mk('shortcuts', 'text', '快捷键', [354, 151, 39, 16], [341, 140, 478, 33]);
  assert.equal(exemptReason(t2.line, t2.item), '');
  // 其它区域的 text 不走这条
  const t3 = mk('menu', 'text', '标题', [314, 199, 22, 14], [307, 200, 546, 17]);
  assert.equal(exemptReason(t3.line, t3.item), '');
});

test('O3-17 豁免: 挂在工具栏右组按钮下的菜单随按钮右移(D-1); 纵向 / 宽高超差仍报; 会话行豁免不含工作区行', () => {
  const mk = (region: string, role: string, name: string, wb: number[], ob: number[]) => ({
    line: `region=${region} [${role}] ${name}  win [${wb}] ohos [${ob}]`,
    item: { w: { role, name, bounds: wb }, o: { role, name, bounds: ob }, region, d: compareBounds(wb, ob, role, 4) },
  });
  const m1 = mk('menu-more', 'menuitem', '设置… Ctrl+,', [815, 77, 190, 22], [944, 77, 190, 22]);
  assert.ok(exemptReason(m1.line, m1.item).includes('D-1'));
  // Δy 11(旧构建分隔线空行) → 不豁免
  const m2 = mk('menu-more', 'menuitem', '设置… Ctrl+,', [815, 77, 190, 22], [944, 88, 190, 22]);
  assert.equal(exemptReason(m2.line, m2.item), '');
  // 左侧菜单(Δx 小)不走 D-1
  const m3 = mk('menu-title', 'menuitem', '重命名…', [293, 50, 190, 22], [293, 52, 190, 22]);
  assert.equal(exemptReason(m3.line, m3.item), '');
  // 侧栏(FIX-33 收窄): 预置会话行只豁免 Δy(x/宽/高真比); 工作区行 demo-workspace 不豁免(宽度是真差)
  const sess = { w: { role: 'button', name: '新会话 2026-12-04 00:18', bounds: [16, 154, 190, 28] }, o: { bounds: [16, 403, 190, 28] }, d: { dx: 0, dy: 249, dw: 0, dh: 0, fields: 'xywh' } };
  assert.ok(exemptReason('region=sidebar [button] 新会话 2026-12-04 00:18  win [16,154,190,28] ohos [16,403,190,28] Δx0 Δy249 Δw0 Δh0', sess).includes('数据差异'));
  const sessWide = { w: { role: 'button', name: '新会话 2026-12-04 00:18', bounds: [16, 154, 190, 28] }, o: { bounds: [13, 403, 248, 28] }, d: { dx: -3, dy: 249, dw: 58, dh: 0, fields: 'xywh' } };
  assert.equal(exemptReason('region=sidebar [button] 新会话 2026-12-04 00:18  win [16,154,190,28] ohos [13,403,248,28] Δx-3 Δy249 Δw58 Δh0', sessWide), '', '宽差 58 不再被整行豁免(FIX-33)');
  const ws = { w: { role: 'button', name: 'demo-workspace', bounds: [8, 94, 248, 28] }, o: { bounds: [8, 94, 264, 28] } };
  assert.equal(exemptReason('region=sidebar [button] demo-workspace  win [8,94,248,28] ohos [8,94,264,28] Δx0 Δy0 Δw16 Δh0', ws), '');
});

test('O3-17 豁免: 会话行菜单位置由触点决定(右键自动化不可用) → x/y 不比, 宽高超差仍报', () => {
  const ok = { w: { role: 'menuitem', name: '重命名…', bounds: [225, 225, 190, 22] }, o: { bounds: [125, 73, 190, 22] }, d: { dx: -100, dy: -152, dw: 0, dh: 0, fields: 'xywh' } };
  assert.ok(exemptReason('region=menu-session [menuitem] 重命名…  win [225,225,190,22] ohos [125,73,190,22] Δx-100 Δy-152 Δw0 Δh0', ok).includes('触点'));
  const bad = { w: { role: 'menuitem', name: '重命名…', bounds: [225, 225, 190, 22] }, o: { bounds: [125, 73, 188, 28] }, d: { dx: -100, dy: -152, dw: -2, dh: 6, fields: 'xywh' } };
  assert.equal(exemptReason('region=menu-session [menuitem] 重命名…  win [225,225,190,22] ohos [125,73,188,28] Δx-100 Δy-152 Δw-2 Δh6', bad), '');
});

test('FIX-31: DEFERRED 已清空 —— 设置 6 页 + 向导 6 步不再整页转出, 与其它界面一样不命中', () => {
  assert.equal(DEFERRED.length, 0);
  for (const s of ['settings-about', 'settings-appearance', 'settings-approval', 'settings-general', 'settings-kernel', 'settings-providers',
    'wizard-config', 'wizard-detect', 'wizard-done', 'wizard-install', 'wizard-select', 'wizard-welcome']) {
    for (const t of ['light', 'dark']) assert.equal(deferredOf(`${s}-${t}`), null, `${s}-${t}`);
  }
  for (const s of ['main-light', 'more-menu-light', 'palette-light', 'shortcuts-light', 'toast-light', 'title-menu-light', 'model-menu-light',
    'composer-menu-light', 'workspace-menu-light', 'session-menu-light', 'settings-aboutish-light']) assert.equal(deferredOf(s), null, s);
});

test('FIX-31: 汇总行 —— 转出清单清空后设置 / 向导有未豁免超差即 FAIL(不再标已转)', () => {
  const mk = (tag: string, same: number, diffs: { reason: string }[]) => ({ tag, same, total: same + diffs.length, diffs, ok: !diffs.some((d) => !d.reason) });
  assert.match(summaryLine(mk('settings-about-light', 0, [{ reason: '' }, { reason: '' }])), /FAIL$/);
  assert.match(summaryLine(mk('wizard-done-light', 3, [])), /PASS$/);
  assert.match(summaryLine(mk('palette-light', 3, [{ reason: 'D-1' }])), /PASS$/);
  assert.match(summaryLine(mk('main-light', 1, [{ reason: '' }])), /FAIL$/);
});

test('FIX-31: 向导条目「纯垂直平移」(x / 宽高在容差内, 只有 Δy 超差)判 wizardShiftOnly; 有横向或尺寸差不判', () => {
  const mk = (role: string, dx: number, dy: number, dw = 0, dh = 0) => ({ w: { role, name: 'x', bounds: [0, 0, 1, 1] }, o: { bounds: [dx, dy, 1, 1] }, d: { dx, dy, dw, dh, fields: 'xywh' } });
  assert.equal(wizardShiftOnly(mk('button', 0, 130, -1, 0)), true);
  assert.equal(wizardShiftOnly(mk('heading', 0, 113)), true);
  assert.equal(wizardShiftOnly(mk('button', 1, 177, -1, 0)), true);
  assert.equal(wizardShiftOnly(mk('button', 10, 0, -21, -1)), false, 'dx 10 不是平移');
  assert.equal(wizardShiftOnly(mk('button', 0, 130, -8, 0)), false, 'dw -8 尺寸差');
    assert.equal(wizardShiftOnly(mk('button', 0, 130, 0, 5)), false, 'dh 5 尺寸差');
  assert.equal(wizardShiftOnly(null), false);
});

test('FIX-31: 向导区域纯平移条目豁免(卡垂直居中, 内容高度差), 非平移条目不豁免', () => {
  const line = (name: string, wb: number[], ob: number[], d: string) => `region=wizard [button] ${name}  win ${JSON.stringify(wb)} ohos ${JSON.stringify(ob)} ${d}`;
  const shift = { w: { role: 'button', name: '上一步', bounds: [292, 536, 77, 28] }, o: { bounds: [292, 620, 76, 28] }, region: 'wizard', d: { dx: 0, dy: 84, dw: -1, dh: 0, fields: 'xywh' } };
  assert.match(exemptReason(line('上一步', shift.w.bounds, shift.o.bounds, 'Δx0 Δy84 Δw-1 Δh0'), shift), /向导卡垂直居中/);
  const wide = { ...shift, d: { dx: 10, dy: 84, dw: -21, dh: -1, fields: 'xywh' } };
  assert.equal(exemptReason(line('上一步', shift.w.bounds, [302, 620, 56, 27], 'Δx10 Δy84 Δw-21 Δh-1'), wide), '', '横向 / 尺寸超差的旧数据不得豁免');
  const other = { ...shift, region: 'settings-about' };
  assert.equal(exemptReason('region=settings-about [button] 上一步  win [292,536,77,28] ohos [292,620,76,28] Δx0 Δy84 Δw-1 Δh0', other), '', '非 wizard 区域不适用');
});

test('FIX-31: 设置 3 条平台差逐条登记(内核演示徽章 / 密钥掩码字宽 / 许可折叠行), 同页其它条目照常真比', () => {
  assert.match(exemptReason('region=settings-kernel [text] 演示(假数据)  win [780,138,74,16] ohos [762,136,92,19] Δx-18 Δy-2', null), /演示徽章/);
  assert.match(exemptReason('region=settings-providers [text] 密钥 ····1234  win [781,134,73,16] ohos [775,134,79,15] Δx-6 Δy0', null), /字宽/);
  assert.match(exemptReason('region=settings-about [button] Lucide(ISC License)  win [306,281,548,16] ohos [306,276,548,16] Δx0 Δy-5 Δw0 Δh0', null), /许可折叠行/);
  assert.equal(exemptReason('region=settings-kernel [button] 保存  win [780,138,74,28] ohos [700,136,92,28] Δx-80 Δy-2 Δw18 Δh0', null), '', '同页其它条目不豁免');
  assert.equal(exemptReason('region=settings-general [text] 演示(假数据)  win [780,138,74,16] ohos [762,136,92,19] Δx-18 Δy-2', null), '', '区域限定');
});

test('FIX-31: 真实证据 —— 设置 6 页 + 向导 6 步 parityBounds 容差 4 无未豁免超差', () => {
  for (const t of ['settings-general', 'settings-appearance', 'settings-kernel', 'settings-approval', 'settings-providers', 'settings-about',
    'wizard-welcome', 'wizard-detect', 'wizard-select', 'wizard-install', 'wizard-config', 'wizard-done']) {
    const tag = `${t}-light`;
    const wp = `evidence/parity/${tag}-windows.json`;
    const op = `evidence/parity/ohos-${tag}.json`;
    if (!existsSync(wp) || !existsSync(op)) continue;   // 证据文件不在时跳过(单测不依赖设备)
    const r = parityBounds(JSON.parse(readFileSync(wp, 'utf8')), JSON.parse(readFileSync(op, 'utf8')), 4, tag);
    assert.equal(r.diffs.filter((d) => !d.reason).length, 0, `${tag}: ` + r.diffs.filter((d) => !d.reason).map((d) => d.line).join(' | '));
    assert.equal(r.ok, true, tag);
  }
});
