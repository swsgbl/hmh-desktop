// LOC-F3d(对照表 E9 / C12):空状态,在真实源码上验。两件事:
// 一、两种形态。Windows ChatStream.tsx L191-193(2026-12 初那轮重做 4b3a91e 起才有两种;对照表 E9 / C12 是对着旧基准验的,当时只有一种):
//   没有当前会话(activeSession === '')=「开始新会话 / 新建一个会话,或从左侧选择」+「新建会话」按钮;
//   已经在一个空会话里          =「描述你的目标 / 输入你的目标,回车发送 · Shift+Enter 换行」,没有按钮。
//   深开鸿此前只有前一种:进了会话也照旧显示「开始新会话」和按钮(2026-12-12 读源码查出,取证机上看到)。
// 二、按 Windows 的真实渲染逐项重对。E9 那一行当初是对着「设计蓝本」验的;用 Windows 工作树的现成产物量过(f3e-win-empty.mjs,假主机,
//   1280x800 与 1160x691 两种形态):块在内容列里垂直居中(stream.css L8-9),四周内边距 24、子项间距 6、裸 44px 图标(下边距 6)、
//   标题 22/26 semibold、正文 13/19.5(下边距 12)、按钮 .btn.primary(min-h 28 · pad 0 12 · r8 · medium)。深开鸿原先靠顶、72px 图标底块、
//   上 72 / 下 24、间距 10、按钮 85x36。靠顶的原因:内容列的百分比最小高度在 Scroll 里不生效;改用量到的视口高也不行(这个平台上
//   constraintSize 的约束只在节点创建时算一次, 状态之后变了不重新应用)。最后在 Scroll 上设内容对齐(空状态 Center、否则 Top)。
// 词条直接读运行时词典 I18n.ets(与 locf3-i18n.test.ts 同一个办法;tests/i18n-dict.ts 是旧子集);页面是 struct,只能读源码做接线断言。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

/* ---------- 词条 ---------- */

const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const zhStart = i18n.indexOf('const zh: Record<string, string> = {');
const enStart = i18n.indexOf('const en: Record<string, string> = {');
assert.ok(zhStart >= 0 && enStart > zhStart, 'I18n.ets 里找得到 zh / en 两张表');
const zh = i18n.slice(zhStart, enStart);
const en = i18n.slice(enStart);

/** 表里某个键的值(字符串字面量按 JS 规则求值);没有 = undefined;出现多次 = 抛错 */
function entry(block: string, key: string): string | undefined {
  const re = new RegExp(`^  '${key}': (.*),$`, 'gm');
  const hits = [...block.matchAll(re)].map((m) => m[1]);
  assert.ok(hits.length <= 1, `键 ${key} 在这张表里出现了 ${hits.length} 次`);
  if (hits.length === 0) return undefined;
  return Function(`"use strict"; return (${hits[0]});`)() as string;
}

/** Windows apps/desktop/renderer/src/i18n.ts(中文 L114-117、英文 L683-686;按钮 L118 / L687)的逐字对照 */
const WIN: Record<string, [string, string]> = {
  'stream.emptyTitle': ['开始新会话', 'Start a new session'],
  'stream.emptyBody': ['新建一个会话,或从左侧选择', 'Create a session, or pick one from the left'],
  'stream.emptyTitleWithSession': ['描述你的目标', 'Describe your goal'],
  'stream.emptyBodyWithSession': ['输入你的目标,回车发送 · Shift+Enter 换行', 'Type your goal and press Enter · Shift+Enter for a new line'],
  'stream.newChat': ['新建会话', 'New session'],
};

test('词条:两种形态的四个键(加按钮)zh/en 都在,与 Windows i18n.ts 逐字', () => {
  for (const [k, [z, e]] of Object.entries(WIN)) {
    assert.equal(entry(zh, k), z, `zh ${k}`);
    assert.equal(entry(en, k), e, `en ${k}`);
  }
});

/* ---------- 接线(读源码逐处核对) ---------- */

const pane = lf(join(etsDir, 'pages', 'WorkspacePane.ets'));

/** 空状态那一块:从外层条件起到这一块的收口(10 个空格加右花括号)为止 */
function emptyBlock(): string {
  const head = '          if (this.streamEmpty()) {';
  const from = pane.indexOf(head);
  assert.ok(from >= 0, '找得到空状态的外层条件');
  const to = pane.indexOf('\n          }\n', from);
  assert.ok(to > from, '空状态块有收口');
  return pane.slice(from, to);
}

test('接线:空状态的标题和正文按「有没有当前会话」选词条(没有会话 = 开始新会话;在会话里 = 描述你的目标)', () => {
  const b = emptyBlock();
  assert.ok(b.includes("Text(this.L(this.noSession() ? 'stream.emptyTitle' : 'stream.emptyTitleWithSession'))"), '标题');
  assert.ok(b.includes('Text(this.L(this.emptyBodyKey()))'), '正文(LOC-F3z:词条由 emptyBodyKey 选 —— 有会话 / 窄窗 / 宽窗, 见 locf3z-stream-follow.test.ts)');
  assert.ok(!b.includes("Text(this.L('stream.emptyTitle'))"), '旧写法(标题不随会话变)不在了');
  assert.ok(!b.includes("Text(this.L('stream.emptyBody'))"), '旧写法(正文不随会话变)不在了');
});

test('接线:「新建会话」按钮只在没有当前会话时渲染(Windows L193 的 activeSession === \'\' && <button>)', () => {
  const b = emptyBlock();
  const gate = 'if (this.noSession()) {';
  const g = b.indexOf(gate);
  assert.ok(g >= 0, '按钮外面有「没有当前会话」这个条件');
  const btn = b.indexOf("Button(this.L('stream.newChat'))");
  assert.ok(btn > g, '按钮在这个条件里面');
  assert.equal(b.slice(g + gate.length, btn).trim(), '', '条件与按钮之间没有别的东西');
  const ind = b.slice(b.lastIndexOf('\n', g - 1) + 1, g);
  const tail = '.onClick(() => this.emitNewSession())';
  const close = pane.slice(pane.indexOf(tail, pane.indexOf(gate)) + tail.length).match(/^\n( *)\}\n/);
  assert.ok(close !== null && close[1] === ind, '条件在这一块的末尾收口');
});

test('接线:空状态块按 Windows .stream-empty 对齐 —— 四周内边距 24、子项间距 6、裸 44px 图标加下边距 6', () => {
  const b = emptyBlock();
  assert.ok(b.includes('            Column({ space: 6 }) {\n'), '子项间距 6');
  assert.ok(b.includes("            .width('100%')\n            .padding(24)\n            .justifyContent(FlexAlign.Center)\n"), '块撑满列宽、四周 24、子项居中');
  assert.ok(b.includes("LucideIcon({ name: 'square-pen', side: 44, color: this.tc(Th.c.label3) })   // LOC-F3h:Windows ChatStream.tsx L190 size 44、描边 1.75(原先是 1.5, 比 Windows 细)\n                .margin({ bottom: 6 })\n"), '裸 44px 图标(第三级标签色), 下边距 6');
  assert.ok(!b.includes('.height(72)'), '72px 的图标底块不在了');
  assert.ok(!b.includes('.backgroundColor(this.tc(Th.c.fillTertiary))'), '图标底块的底色不在了');
});

test('接线:标题 / 正文 / 按钮的度量与 Windows 实测一致(22/26 semibold · 13/19.5 加下边距 12 · 28 高左右 12 medium)', () => {
  const b = emptyBlock();
  assert.ok(b.includes("Text(this.L(this.noSession() ? 'stream.emptyTitle' : 'stream.emptyTitleWithSession'))\n                .fontSize(Metrics.fontTitle1)\n                .lineHeight(Metrics.title1LH)\n                .fontWeight(600)"), '标题');
  assert.ok(b.includes('Text(this.L(this.emptyBodyKey()))\n                .fontSize(Metrics.fontBody)\n                .lineHeight(19.5)'), '正文 13 / 19.5');
  assert.ok(b.includes('                .constraintSize({ maxWidth: 360 })\n                .margin({ bottom: 12 })\n'), '正文最宽 360、下边距 12');
  assert.ok(b.includes('                  .fontWeight(FontWeight.Medium)\n'), '按钮 medium');
  assert.ok(b.includes('                  .borderRadius(Metrics.btnRadius)\n                  .height(Metrics.btnH)\n                  .padding({ left: 12, right: 12 })\n'), '按钮圆角 8、28 高、左右 12');
  assert.ok(!b.includes('.height(Metrics.btnH + 8)'), '加高的按钮不在了');
  // 空状态用到的主题度量必须是 Windows 实测的那几个值(有人改了主题这里会红)
  const theme = lf(join(etsDir, 'theme', 'Theme.ets'));
  for (const line of [
    'static readonly btnH: number = 28',
    'static readonly btnRadius: number = 8',
    'static readonly fontBody: number = 13;',
    'static readonly fontTitle1: number = 22;',
    'static readonly title1LH: number = 26',
  ]) {
    assert.ok(theme.includes(line), `Theme.ets 里有「${line}」`);
  }
});

test('接线:空状态靠会话流 Scroll 的内容对齐来居中(内容比视口短时居中、比视口长时照常从头滚动);空状态时不挂空的列表', () => {
  // Windows stream.css L8-9 .stream-col{flex:1 0 auto} + .is-empty{justify-content:center} 的同一套几何。
  // 不用「内容列设最小高度」: 这个平台上 constraintSize 的约束只在节点创建时算一次, 状态之后变了不重新应用;百分比最小高度在 Scroll 里也不生效。
  const align = '      .align(this.streamEmpty() ? Alignment.Center : Alignment.Top)\n';
  const alignAt = pane.indexOf(align);
  assert.ok(alignAt > 0, 'Scroll 的内容对齐随「空不空」切换');
  const idAt = pane.indexOf(".id('p-stream')");
  const between = pane.slice(alignAt, idAt);
  assert.ok(idAt > alignAt && between.split('\n').length <= 20 && !between.includes('Scroll('), '.align 设在会话流这个 Scroll 上(它的 id 之前, 中间没有别的 Scroll)');
  assert.equal(pane.split('.align(').length - 1, 1, '会话流 Scroll 只有一条内容对齐(改的是原先那条, 不另加)');
  assert.ok(!pane.includes('.align(Alignment.Top)\n'), '写死的顶对齐不在了');
  // 内容列自己的属性链(从内边距到 onAreaChange):只限最大宽, 不设最小高度、不管居中
  const colAt = pane.indexOf('        .padding({ left: 24, right: 24, top: 20, bottom: 16 })');
  const colChain = pane.slice(colAt, pane.indexOf('.onAreaChange(', colAt));
  assert.ok(colAt > 0 && colChain.includes('.constraintSize({ maxWidth: 820 })'), '内容列仍限最大宽 820');
  assert.ok(!colChain.includes('minHeight'), '内容列不再设最小高度');
  assert.ok(!colChain.includes('.justifyContent('), '内容列不再自己管居中');
  assert.ok(!pane.includes(".constraintSize({ minHeight: '100%' })"), '原先那条百分比最小高度不在了');
  // StreamItemsView 包在「不是空状态」的条件里, 条件与它之间没有别的东西
  const sv = pane.indexOf('          StreamItemsView({');
  const gate = pane.lastIndexOf('if (!this.streamEmpty()) {', sv);
  assert.ok(sv > 0 && gate > 0 && gate < sv, 'StreamItemsView 在「不是空状态」的条件里');
  assert.equal(pane.slice(gate, sv).split('\n').length, 2, '条件与 StreamItemsView 之间只隔一个换行');
  assert.ok(pane.includes('\n            })\n          }\n        }\n        .padding({ left: 24, right: 24, top: 20, bottom: 16 })'), '条件在内容列收尾之前收口, 内容列的内边距没动(Windows .stream padding 20 / 24 / 16)');
});

/** 某个布尔方法 return 后面的那个表达式(把源码里的表达式原样拿出来跑) */
function returnExpr(name: string): string {
  const m = pane.match(new RegExp(`private ${name}\\(\\): boolean \\{\\n    return (.+)\\n  \\}`));
  assert.ok(m !== null, `找得到 private ${name}(): boolean`);
  return m![1];
}

test('接线:「没有当前会话」是方法出口(本平台 getter 冷启动即崩,见 tc 的注释),与输入框置灰用的是同一条判定', () => {
  const expr = returnExpr('noSession');
  assert.equal(expr, "this.activeId === '' || typeof this.activeId !== 'string'");
  assert.ok(!pane.includes('get noSession('), '不是 getter');
  assert.ok(pane.includes("noSession: this.activeId === '' || typeof this.activeId !== 'string',"), '输入框置灰的判定(两处必须是同一条)');
  // 表达式读的是 this.activeId, 所以把各种值当成 this 上的属性传进去跑
  const f = (id: unknown): boolean => Function(`"use strict"; return (${expr});`).call({ activeId: id }) as boolean;
  assert.equal(f(''), true, '没有会话');
  assert.equal(f('web-abc'), false, '在一个会话里');
  assert.equal(f(undefined), true, '异常值按没有会话算(输入框也是置灰的)');
  assert.equal(f(null), true);
});

test('接线:「会话流是空的」= 没有条目、没有流式文字、没有等待占位(Windows ChatStream.tsx L181 的 empty)', () => {
  const expr = returnExpr('streamEmpty');
  assert.equal(expr, 'this.chat.items.length === 0 && !this.chat.streaming && this.chat.wait === null');
  const f = (chat: object): boolean => Function(`"use strict"; return (${expr});`).call({ chat }) as boolean;
  assert.equal(f({ items: [], streaming: '', wait: null }), true, '什么都没有');
  assert.equal(f({ items: [{ id: 'u1' }], streaming: '', wait: null }), false, '有条目');
  assert.equal(f({ items: [], streaming: '片段', wait: null }), false, '有流式文字');
  assert.equal(f({ items: [], streaming: '', wait: { kind: 'slow' } }), false, '有等待占位');
  assert.equal(pane.split('if (this.streamEmpty()) {').length - 1, 1, '空状态块只在 streamEmpty() 时渲染');
});

test('分档间距模块(model/StreamLayout.ets)对齐 Windows 之后没有使用者, 连同它的旧孪生测试一起删了', () => {
  assert.ok(!existsSync(join(etsDir, 'model', 'StreamLayout.ets')), 'StreamLayout.ets 已删除');
  assert.ok(!existsSync(join(here, 'stream-layout.ts')), 'tests/stream-layout.ts 已删除');
  assert.ok(!existsSync(join(here, 'stream-layout.test.ts')), 'tests/stream-layout.test.ts 已删除');
  assert.ok(!pane.includes('streamSpacing'), 'WorkspacePane.ets 不再用 streamSpacing');
  assert.ok(!pane.includes("from '../model/StreamLayout'"), 'WorkspacePane.ets 不再引入它');
});
