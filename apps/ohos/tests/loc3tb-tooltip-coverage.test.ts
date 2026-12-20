// LOC-3Tb 回归: 侧栏 7 处工具提示的覆盖面(深开鸿端 1:1 缺口: Windows 有而深开鸿没有的悬停提示)。
// 本棒补 7 处: 搜索框 / 清除搜索钮 / 工作区栏 / 会话行的四个悬停钮(置顶 · 导出 · 归档 · 删除)。
// 只加提示: 文案都用 model/I18n.ets 里已有的键(键名与 Windows 相同), 已有锚点的 id 不改(parity 导出靠它们)。
// 读源码做断言(设备上没有 tsx, 由宿主机跑; 写法同 tests/loc3ta-tooltip-coverage.test.ts)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ets = join(here, '..', 'entry', 'src', 'main', 'ets');
const read = (...p: string[]): string => readFileSync(join(ets, ...p), 'utf8').replace(/\r\n/g, '\n');

const sidebar = read('pages', 'Sidebar.ets');
const row = read('components', 'SessionRowItem.ets');
const count = (src: string, needle: string): number => src.split(needle).length - 1;

test('Sidebar.ets 源码: 搜索框 / 清除搜索钮 / 工作区栏有提示; 文案键与 Windows 相同', () => {
  assert.ok(sidebar.includes(".onHover((h: boolean) => { if (this.clearHeld) { return }; tipHover('sb-search', this.L('side.searchTip'), h) })"), '搜索框: side.searchTip(锚点沿用已有的 sb-search; 指针在清除钮上时不排 —— 见下一条)');
  // LOC-F3g:获焦时多记一笔 this.searchFocus(聚焦样式的底色 / 描边 / 外圈看它), 其余顺序不变
  // LOC-F3w3:末尾再补做 Ctrl+F 记下的全选(searchOnFocus), 前面三步的顺序不变
  assert.ok(sidebar.includes(".onFocus(() => { tipHide(); this.searchFocus = true; AppStorage.setOrCreate('sbSearchFocused', true); this.searchOnFocus() })"), '搜索框获焦: 先收起提示, 再记下焦点状态, 再照原样写 sbSearchFocused, 再补做记下的全选(LOC-F3w3)');
  assert.ok(sidebar.includes(".id('tip-sb-clear')"), '清除搜索钮打上 id tip-sb-clear');
  assert.ok(sidebar.includes(".onHover((h: boolean) => { this.clearHeld = h; tipHover('tip-sb-clear', this.L('side.clearSearch'), h) })"), '清除搜索钮: side.clearSearch(并记下指针在钮上)');
  assert.ok(sidebar.includes(".onClick(() => { tipHide(); this.search = '' })"), '点清除钮: 先收起提示, 再清空搜索');
  assert.ok(sidebar.includes(".id('tip-sb-ws')"), '工作区栏打上 id tip-sb-ws');
  assert.ok(sidebar.includes("tipHover('tip-sb-ws', this.L('side.wsBarAria'), h)"), '工作区栏: side.wsBarAria');
});

test('Sidebar.ets 源码: 清除钮嵌在搜索框里 —— 悬停进入事件先子后父, 父不得盖掉子的提示(实机 sb-clear 曾因此显示成搜索框的提示)', () => {
  assert.ok(sidebar.includes("private clearHeld: boolean = false"), '有「指针在清除钮上」的标记');
  assert.ok(sidebar.includes("@State @Watch('onSearchChanged') search: string = ''"), 'search 有 @Watch: 搜索清空时清除钮随之销毁、收不到离开事件, 标记要在这里复位');
  assert.ok(sidebar.includes("if (this.search === '') { this.clearHeld = false; tipHide() }"), '清空搜索 → 复位标记(否则搜索框的提示从此不显示)并收起提示(LOC-3Tc: 指针停在清除钮上用退格删空, 清除钮被销毁、收不到离开事件)');
});

test('Sidebar.ets 源码: 搜索框 / 清除钮 / 工作区栏的提示是从 Tooltip 导入的 tipHover', () => {
  assert.ok(sidebar.includes("import { tipScheduleId, tipHover, tipHide } from '../components/Tooltip'"), 'import 里有 tipHover');
});

test('SessionRowItem.ets 源码: 四个悬停钮各有唯一锚点 id, 提示并进原有的 .onHover', () => {
  assert.ok(row.includes("import { tipHover, tipHide } from './Tooltip'"), '从 Tooltip 导入 tipHover / tipHide');
  assert.ok(row.includes("return 'tip-row-' + this.rowId() + '-' + kind"), '锚点 id = tip-row-<会话id>-<钮>(每行每个钮唯一)');
  assert.ok(row.includes(".id(this.tipId('pin'))"), '置顶钮打上 id');
  assert.ok(row.includes(".id(this.tipId('export'))"), '导出钮打上 id');
  assert.ok(row.includes(".id(this.tipId('archive'))"), '归档钮打上 id');
  assert.ok(row.includes(".id(this.tipId('delete'))"), '删除钮打上 id');
});

test('SessionRowItem.ets 源码: 四个悬停钮的文案键与 Windows 相同; 置顶钮已置顶时换成「取消置顶」', () => {
  assert.ok(row.includes("tipHover(this.tipId('pin'), (this.pinned) ? this.tr('side.unpinTitle') : this.tr('side.pinTip'), h)"), '置顶钮: 已置顶 side.unpinTitle, 否则 side.pinTip「置顶 / 取消置顶」(Windows tooltip 同款; accessibilityText 仍用 side.pinTitle —— LOC-3Tc 对齐 Windows)');
  assert.ok(row.includes("tipHover(this.tipId('export'), this.tr('side.exportTitle'), h)"), '导出钮: side.exportTitle');
  assert.ok(row.includes("tipHover(this.tipId('archive'), this.tr('side.archiveTitle'), h)"), '归档钮: side.archiveTitle');
  assert.ok(row.includes("tipHover(this.tipId('delete'), this.tr('side.trashTitle'), h)"), '删除钮: side.trashTitle');
});

test('SessionRowItem.ets 源码: 点四个悬停钮都先收起提示再执行', () => {
  assert.ok(row.includes(".onClick(() => { tipHide(); this.firePin() })"), '置顶钮');
  assert.ok(row.includes(".onClick(() => { tipHide(); this.fireExport() })"), '导出钮');
  assert.ok(row.includes(".onClick(() => { tipHide(); this.fireArchive() })"), '归档钮');
  assert.ok(row.includes(".onClick(() => { tipHide(); this.fireTrash() })"), '删除钮');
});

test('SessionRowItem.ets: .onHover( 恰好 5 次(行自己 1 个 + 四个钮各 1 个)—— 提示并进原有的 .onHover, 没有新增', () => {
  // 同一个组件加第二个 .onHover 会覆盖前一个(按住底色 / 行悬停展开就坏了)
  assert.equal(count(row, '.onHover('), 5);
});

test('Sidebar.ets: .onHover( 恰好 5 次(过滤钮 / 分组头原有 2 个 + 本棒新增 3 个); 已有的两个 id 还在', () => {
  assert.equal(count(sidebar, '.onHover('), 5);
  assert.ok(sidebar.includes(".id('sb-search')"), '搜索框的 id sb-search 还在(parity 导出靠它)');
  assert.ok(sidebar.includes(".id('tip-sb-filter')"), '过滤钮的 id tip-sb-filter 还在(LOC-3K 的位置回归靠它)');
});
