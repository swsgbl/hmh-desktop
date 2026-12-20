// LOC-3Tc 回归: 检查器 4 处工具提示 + 两处文案对齐 Windows + 一处收起(深开鸿端 1:1 缺口: Windows 有而深开鸿没有的悬停提示)。
// 本棒补 4 处: 可复制值 CopyValue(总览「当前会话」/ 远程页签的手机地址共用)/ 文件页签「浏览…」钮 / 面包屑「上级」钮 / 变更列表每行的状态字母。
// 只加提示: 文案都用 model/I18n.ets 里已有的键(键名与 Windows 相同), 已有锚点的 id 不改 —— 只有状态字母一处按任务改成带序号(id 全相同的话提示只会锚到第一个), parity-map 跟着按前缀认。
// 读源码做断言(设备上没有 tsx, 由宿主机跑; 写法同 tests/loc3tb-tooltip-coverage.test.ts)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ohos = join(here, '..');
const ets = join(ohos, 'entry', 'src', 'main', 'ets');
const readEts = (...p: string[]): string => readFileSync(join(ets, ...p), 'utf8').replace(/\r\n/g, '\n');
const readOhos = (...p: string[]): string => readFileSync(join(ohos, ...p), 'utf8').replace(/\r\n/g, '\n');

const group = readEts('components', 'GroupCell.ets');
const files = readEts('components', 'FilesPane.ets');
const diff = readEts('components', 'DiffPane.ets');
const parityMap = readOhos('scripts', 'parity-map.mjs');
const row = readEts('components', 'SessionRowItem.ets');
const i18n = readEts('model', 'I18n.ets');
const sidebar = readEts('pages', 'Sidebar.ets');
const count = (src: string, needle: string): number => src.split(needle).length - 1;

test('GroupCell.ets 源码: 可复制值 CopyValue 有提示「点击复制 · <值>」, 每个实例有自己的锚点 id', () => {
  assert.ok(group.includes("import { tipHover, tipHide } from './Tooltip'"), '从 Tooltip 导入 tipHover / tipHide');
  assert.ok(group.includes("let copySeq: number = 0"), '有模块级序号(同一页可能有多个实例)');
  assert.ok(group.includes("copySeq = copySeq + 1"), '序号要递增(不递增的话所有实例同一个 id)');
  assert.ok(group.includes("return 'tip-copy-' + copySeq.toString()"), '锚点 id = tip-copy-<序号>; id 相同的话提示只会锚到页面上第一个');
  assert.ok(group.includes("private tipAnchor: string = nextCopyTipId()"), '每个实例在构造时取一个自己的锚点 id');
  assert.ok(group.includes("return this.L('dock.copyTip') + ' · ' + this.text"), '文案 = dock.copyTip + 「 · 」 + 值(Windows Inspector.tsx L94: `${L.copyTip} · ${text}`)');
  assert.ok(group.includes(".id(this.tipAnchor)"), 'Text 打上本实例的锚点 id');
  assert.ok(group.includes(".onHover((h: boolean) => { tipHover(this.tipAnchor, this.tipLabel(), h) })"), '提示挂在 Text 自己的 .onHover 上');
  assert.ok(group.includes(".onClick(() => {\n        tipHide()\n        this.pressed = true"), '点它: 先收起提示, 再照原样按下 + 复制');
});

test('GroupCell.ets: .onHover( 恰好 1 次(改前 0)—— CopyValue 只挂这一个', () => {
  // 同一个组件加第二个 .onHover 会覆盖前一个
  assert.equal(count(group, '.onHover('), 1);
});

test('FilesPane.ets 源码: 「浏览…」钮与面包屑「上级」钮有提示; 文案键与 Windows 相同', () => {
  assert.ok(files.includes(".id('tip-ws-browse')"), '浏览钮打上 id tip-ws-browse');
  assert.ok(files.includes("tipHover('tip-ws-browse', this.L('dock.browseAria'), h)"), '浏览钮: dock.browseAria(Windows <Tip label={D.browseAria}>)');
  assert.ok(files.includes(".onClick(() => { tipHide(); this.browse() })"), '点浏览钮: 先收起提示, 再浏览');
  assert.ok(files.includes(".id('tip-fs-up')"), '上级钮打上 id tip-fs-up');
  assert.ok(files.includes("tipHover('tip-fs-up', this.L('dock.parent'), h)"), '上级钮: dock.parent(Windows <Tip label={D.parent}>)');
});

test('FilesPane.ets: .onHover( 恰好 4 次(原有 2 个: 工作区下拉钮 / 文件行; 本棒新增 2 个)', () => {
  assert.equal(count(files, '.onHover('), 4);
  assert.ok(files.includes("tipHover('tip-ws-picker', this.L('dock.wsPickerTip'), h)"), '工作区下拉钮原有的提示还在(LOC-3Ta)');
});

test('DiffPane.ets 源码: 变更列表每行的状态字母有提示「<状态标签> (<字母>)」, 每行一个锚点', () => {
  assert.ok(diff.includes("import { tipHover } from '../components/Tooltip'"), '从 Tooltip 导入 tipHover');
  assert.ok(diff.includes("return 'tip-diff-state-' + idx.toString()"), '锚点 id = tip-diff-state-<行序号>; 每行一个');
  assert.ok(diff.includes(".id(this.diffTipId(idx))"), '状态字母打上本行的锚点 id');
  assert.ok(diff.includes("(c: DiffEntry, idx: number) => {"), 'ForEach 回调带行序号');
  assert.ok(diff.includes("tipHover(this.diffTipId(idx), this.stateLabel(diffKind(c.state)) + ' (' + diffLetter(c.state) + ')', h)"), '提示文案与 accessibilityText 同一个式子(Windows Inspector.tsx L217: `${stateLabel} (${c.state || M})`)');
  assert.ok(!diff.includes(".id('tip-diff-state')"), '不再用写死的 tip-diff-state(所有行同一个 id, 提示只会锚到第一行)');
});

test('DiffPane.ets: .onHover( 恰好 1 次(改前 0)', () => {
  assert.equal(count(diff, '.onHover('), 1);
});

test('parity-map.mjs: 结构导出按前缀认状态字母的锚点(否则变更页签的结构导出会少掉状态字母)', () => {
  assert.ok(parityMap.includes("a.id.startsWith('tip-diff-state')"), '按 tip-diff-state 前缀认');
  assert.ok(!parityMap.includes("a.id === 'tip-diff-state'"), '不再按写死的 id 认');
});

test('SessionRowItem.ets 源码: 置顶钮的提示文案对齐 Windows「置顶 / 取消置顶」(side.pinTip)', () => {
  assert.ok(row.includes("tipHover(this.tipId('pin'), (this.pinned) ? this.tr('side.unpinTitle') : this.tr('side.pinTip'), h)"), '提示: 已置顶 side.unpinTitle, 否则 side.pinTip');
  assert.ok(row.includes(".accessibilityText((this.pinned) ? this.tr('side.unpinTitle') : this.tr('side.pinTitle'))"), '无障碍文字仍用 side.pinTitle「置顶」(只改提示)');
});

test('I18n.ets 源码: 工作区栏的文案与 Windows 相同; 置顶那句两把钥匙都在', () => {
  assert.ok(i18n.includes("'side.wsBarAria': '工作区管理(切换/添加)'"), '中文: 工作区管理(切换/添加)');
  assert.ok(i18n.includes("'side.wsBarAria': 'Workspace management (switch/add)'"), '英文: Workspace management (switch/add)');
  assert.ok(!i18n.includes("'side.wsBarAria': '工作区栏'"), '不再有旧文案「工作区栏」');
  assert.ok(!i18n.includes("'side.wsBarAria': 'Workspace bar'"), '不再有旧文案「Workspace bar」');
  assert.ok(i18n.includes("'side.pinTip': '置顶 / 取消置顶'"), 'side.pinTip 是 Windows 那句');
  assert.ok(i18n.includes("'side.pinTitle': '置顶'"), 'side.pinTitle「置顶」留给无障碍文字和行菜单');
});

test('Sidebar.ets 源码: 搜索清空时除了复位悬停标记, 还要收起提示(指针停在清除钮上用退格删空, 清除钮被销毁、收不到离开事件, 提示会一直挂着)', () => {
  assert.ok(sidebar.includes("if (this.search === '') { this.clearHeld = false; tipHide() }"), 'onSearchChanged 里复位标记 + tipHide()');
  assert.ok(sidebar.includes("import { tipScheduleId, tipHover, tipHide } from '../components/Tooltip'"), 'tipHide 已在 import 里');
});
