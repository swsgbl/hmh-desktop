// LOC-3Td 回归: 助手正文里 markdown 链接的悬停提示(深开鸿端 1:1 缺口的最后一处: Windows 有而深开鸿没有的悬停提示)。
// 本棒补 1 处: 正文里的链接(Windows components/stream/markdown.tsx L18 的 Tip, label = url: 悬停显示链接地址, 点击 = 拷贝地址)。
// 只加提示: 文案就是链接地址本身, 不走 I18n; 已有锚点的 id(pr-heading)不改。
//
// 做法的取舍(2026-12-10 在深开鸿虚拟机的实机上定的, 这个文件按最终留在源码里的「做法乙」断言):
//   做法甲(Span 上打 .id, 再用 tipHover(id) 查组件矩形)—— **在这台机器上走不通**: Span 的 .onHover 收得到事件
//     (hilog: AceText on span hover event isHover=1), 但 Span 上的 id 运行时查不到组件
//     (hilog: inspector Can't find component), 自检「A 提示没出现」。以上是监督者在设备上实测的。
//   做法乙(留在源码里的这个)—— **成立**: .onHover 的第二个参数 HoverEvent 自带 target.area, 用 TipAnchor.from(e.target.area)
//     当锚点、直接调 tipSchedule(url, 锚点), 不打 id、不查组件。自检 SUMMARY pass=4 fail=0。
//   做法丙(锚点打在整个 Text 上, 提示挂在整段下方)—— 只是乙不成立时的退路, 没有用上。
// 锚点的宽度(LOC-3Td 第三段): 悬停事件给的 target.area 是整段的矩形(Span 自己的矩形这台机器上拿不到)。
//   「整段只有一行 + 链接在最左(i === 0)」时锚点收窄到链接文字本身(函数 linkAnchor, 宽度用同一个字号量出来);
//   其余情况(链接在句子中间 / 整段多行)是整段矩形 —— 提示落在整段下方、以整段为中心(平台限制)。
// 读源码做断言(设备上没有 tsx, 由宿主机跑; 写法同 tests/loc3tb-tooltip-coverage.test.ts)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ets = join(here, '..', 'entry', 'src', 'main', 'ets');
const read = (...p: string[]): string => readFileSync(join(ets, ...p), 'utf8').replace(/\r\n/g, '\n');

const md = read('components', 'stream', 'Markdown.ets');
const count = (src: string, needle: string): number => src.split(needle).length - 1;

// link 那一支的 Span: 属性链每行的缩进(14 个空格); 多行写法用数组 join, 不在字符串里写续行符
const IND = ' ';
const span = (line: string): string => IND.repeat(14) + line;
const body = (line: string): string => IND.repeat(16) + line;
const inner = (line: string): string => IND.repeat(18) + line;

test('Markdown.ets 源码: 正文里的链接有提示(= 链接地址), 提示挂在链接 Span 自己的 .onHover 上(做法乙)', () => {
  assert.ok(md.includes("import { TipAnchor, tipSchedule, tipHide } from '../Tooltip'"), '从 Tooltip 导入 TipAnchor / tipSchedule / tipHide(Markdown.ets 在 components/stream/ 里, 路径是上一级)');
  assert.ok(md.includes(".onHover((h: boolean, e: HoverEvent) => {"), '提示挂在 Span 自己的 .onHover 上, 第二个参数是悬停事件(锚点从它身上取)');
  assert.ok(md.includes("const box = TipAnchor.from(e.target.area)"), '锚点 = 悬停事件自带的 target.area(Span 上的 id 在这台机器上查不到组件, 不能走查 id 的路)');
  assert.ok(md.includes("tipSchedule(t.url, linkAnchor(box, i, Metrics.proseLH, MeasureText.measureText(opts)))"), '提示的文案 = 链接地址, 锚点经 linkAnchor 收窄后直接交给 tipSchedule(不经 tipHover / tipScheduleId)');
  assert.ok(md.includes(".onClick(() => { tipHide(); this.copyLink(t.url) })"), '点链接: 先收起提示, 再照原样拷贝地址');
});

test('Markdown.ets 源码: 做法乙的 .onHover 整段与任务书逐字一致(悬停进来且矩形有效 → 出提示并返回; 其余 → 收起)', () => {
  const chain = [
    span('.onHover((h: boolean, e: HoverEvent) => {'),
    body('if (h) {'),
    inner('const box = TipAnchor.from(e.target.area)'),
    inner('if (box.w > 0 && box.h > 0) {'),
    inner('  const opts: MeasureOptions = { textContent: t.text, fontSize: Metrics.fontProse }'),
    inner('  tipSchedule(t.url, linkAnchor(box, i, Metrics.proseLH, MeasureText.measureText(opts)))'),
    inner('  return'),
    inner('}'),
    body('}'),
    body('tipHide()'),
    span('})'),
    span('.onClick(() => { tipHide(); this.copyLink(t.url) })'),
  ].join('\n');
  assert.ok(md.includes(chain), '.onHover 这一段: 进入(h 为真)且矩形宽高都大于 0 → 量链接文字的宽、经 linkAnchor 收窄、tipSchedule 后 return; 否则落到 tipHide; 紧跟 .onClick 那行');
  const guard = [
    inner('if (box.w > 0 && box.h > 0) {'),
    inner('  const opts: MeasureOptions = { textContent: t.text, fontSize: Metrics.fontProse }'),
    inner('  tipSchedule(t.url, linkAnchor(box, i, Metrics.proseLH, MeasureText.measureText(opts)))'),
    inner('  return'),
  ].join('\n');
  assert.ok(md.includes(guard), '矩形无效(宽或高为 0)时不拿它当锚点: tipSchedule 在判断里面, 判断成立就 return, 不再往下走到 tipHide');
});

test('Markdown.ets 源码: 做法甲(Span 上打 id 查组件)的写法都不在了', () => {
  assert.ok(!md.includes('this.linkId('), '不再用 linkId 组锚点 id(Span 上的 id 运行时查不到组件)');
  assert.ok(!md.includes('linkSeq'), '不再有模块级序号 linkSeq');
  assert.ok(!md.includes('nextLinkSeq'), '不再有取序号的 nextLinkSeq');
  assert.ok(!md.includes('linkBase'), '不再有实例序号字段 linkBase');
  assert.ok(!md.includes('tip-link-'), '不再有 tip-link- 这个前缀');
  assert.ok(!md.includes('tipHover('), '不再调 tipHover(它是按 id 查组件的路)');
  assert.ok(!md.includes('tipScheduleId('), '不再调 tipScheduleId(同上)');
  assert.ok(!md.includes('.id(this.linkId(i))'), '链接的 Span 上不再打 id');
});

test('Markdown.ets 源码: 做法丙(锚点打在整个 Text 上)没有留在源码里', () => {
  assert.ok(!md.includes('let inlineSeq'), '没有模块级序号 inlineSeq');
  assert.ok(!md.includes('nextInlineSeq'), '没有取序号的 nextInlineSeq');
  assert.ok(!md.includes('this.textId'), '没有整个 Text 的锚点 id');
  assert.ok(!md.includes('tip-inline-'), '没有 tip-inline- 这个前缀');
});

test('Markdown.ets 源码: 字色 / 下划线 → onHover → onClick 四行相邻、顺序固定(都在 link 那一支里)', () => {
  const chain = [
    span('.fontColor(this.tc(Th.c.accentText))'),
    span('.decoration({ type: TextDecorationType.Underline, color: this.tc(Th.c.accentText) })'),
    span('.onHover((h: boolean, e: HoverEvent) => {'),
  ].join('\n');
  assert.ok(md.includes(chain), '字色 → 下划线 → onHover: 下划线与 onHover 之间没有别的行(原来夹在中间的 .id 已删)');
  const after = [
    span('})'),
    span('.onClick(() => { tipHide(); this.copyLink(t.url) })'),
    IND.repeat(10) + '} else {',
  ].join('\n');
  assert.ok(md.includes(after), 'onHover 收尾之后紧跟 .onClick 那行, 再就是 link 这一分支的结尾');
});

test('Markdown.ets 源码: 悬停处理只在 build() 里写, InlineText 的字段里没有为提示加的状态', () => {
  const s = md.indexOf('export struct InlineText {');
  const b = md.indexOf('  build() {', s);
  const c = md.indexOf('  private copyLink(', b);
  assert.ok(s >= 0 && b > s && c > b, 'InlineText 里 struct → build() → copyLink 的先后还在');
  assert.ok(!md.slice(s, b).includes('TipAnchor'), 'TipAnchor 只在 build() 的悬停回调里用, 不是字段(锚点每次悬停现取, 不存)');
  assert.ok(md.slice(b, c).includes('TipAnchor.from(e.target.area)'), '锚点是在 build() 里、悬停回调内取的');
  assert.ok(md.includes("private copyLink(url: string): void {"), 'copyLink 方法还在(拷贝地址, 不跳转)');
});

test('Markdown.ets 源码: ForEach 的 key 与已有的锚点 id 没动', () => {
  assert.ok(md.includes('}, (t: InlineTok, i: number) => `t:${i}:${t.kind}:${t.text.length}`)'), 'ForEach 那行的 key 不动');
  assert.ok(md.includes(".id('pr-heading')"), '标题块的 pr-heading 还在(结构导出靠它)');
});

test('Markdown.ets 源码: 两种做法都要的两条', () => {
  assert.ok(!md.includes('.onClick(() => this.copyLink(t.url))'), '不再有不收提示的旧写法');
  assert.ok(md.includes("} else if (t.kind === 'link') {"), '链接分支的条件还在(改坏了它, 链接的字色 / 下划线 / 提示一起没)');
  assert.equal(count(md, '.onHover('), 1);
});

test('Markdown.ets: .onHover( 恰好 1 次(改前 0)—— 只挂在链接的 Span 上', () => {
  // 同一个组件加第二个 .onHover 会覆盖前一个
  assert.equal(count(md, '.onHover('), 1);
});

// ---- LOC-3Td 第三段: 锚点收窄到链接文字(linkAnchor) ----
// TipAnchor 用一个同形的小 class 代替(components/Tooltip.ets 里的那个就是 x / y / w / h 四个 number 字段)。
class TipAnchor {
  x: number = 0;
  y: number = 0;
  w: number = 0;
  h: number = 0;
}

// 下面这份 linkAnchor 是从 Markdown.ets 里原样抄来的; 再由「绑定」那条断言保证两边一字不差。
// 取函数文本: 从 export function linkAnchor( 那一行起, 到之后第一行恰好是 } 为止。
function fnText(src: string): string {
  const lines = src.split('\n');
  const s = lines.findIndex(l => l.startsWith('export function linkAnchor('));
  assert.ok(s >= 0, '源码里有 export function linkAnchor( 这一行');
  const e = lines.indexOf('}', s + 1);
  assert.ok(e > s, 'linkAnchor 之后的某一行恰好是 }(函数结束)');
  return lines.slice(s, e + 1).join('\n');
}

/** LOC-3Td: 链接提示的锚点。悬停事件给的 area 是整段的矩形(Span 自己的矩形这台机器上拿不到):
 *  整段只有一行、且链接是最左边的 token(i === 0)时, 锚点收窄到链接文字本身(宽度用同一个字号量出来);
 *  其余情况(链接在句子中间、或整段不止一行)只能用整段的矩形 —— 提示落在整段下方、以整段为中心。 */
export function linkAnchor(box: TipAnchor, i: number, lineHeight: number, linkWidth: number): TipAnchor {
  const a = new TipAnchor()
  a.x = box.x
  a.y = box.y
  a.w = box.w
  a.h = box.h
  if (i === 0 && box.h <= lineHeight + 0.5 && linkWidth > 0 && linkWidth <= box.w) {
    a.w = linkWidth
  }
  return a
}

// 整段矩形 = 正文一行(高 = 行高 24), 宽 488; 链接「hmharness 文档」量出来 109 宽
const LH = 24;
const mkBox = (h: number = LH): TipAnchor => { const b = new TipAnchor(); b.x = 336; b.y = 200; b.w = 488; b.h = h; return b; };

test('linkAnchor ① 整段一行(高 = 行高)、i=0、linkWidth=109 → w = 109, x / y / h 不变', () => {
  const r = linkAnchor(mkBox(), 0, LH, 109);
  assert.equal(r.w, 109);
  assert.equal(r.x, 336);
  assert.equal(r.y, 200);
  assert.equal(r.h, LH);
});

test('linkAnchor ② i=1(链接在句子中间)→ w 不变(整段宽)', () => {
  assert.equal(linkAnchor(mkBox(), 1, LH, 109).w, 488);
});

test('linkAnchor ③ 整段两行(高 = 2 × 行高)、i=0 → w 不变', () => {
  assert.equal(linkAnchor(mkBox(LH * 2), 0, LH, 109).w, 488);
});

test('linkAnchor ④ linkWidth=0(没量出宽度)→ w 不变', () => {
  assert.equal(linkAnchor(mkBox(), 0, LH, 0).w, 488);
});

test('linkAnchor ⑤ linkWidth 大于整段宽 → w 不变', () => {
  assert.equal(linkAnchor(mkBox(), 0, LH, 489).w, 488);
});

test('绑定: 测试文件里抄的 linkAnchor 与 Markdown.ets 里的那份一字不差(读进来的文本先把 CR 换行换成 LF)', () => {
  const here0 = readFileSync(fileURLToPath(import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(fnText(here0), fnText(md));
});

test('Markdown.ets 源码: 第三段的三条(量宽的 import、MeasureOptions 那一行、linkAnchor 交给 tipSchedule), 旧写法已无', () => {
  assert.ok(md.includes("import { MeasureText, MeasureOptions } from '@kit.ArkUI'"), '从 @kit.ArkUI 导入 MeasureText / MeasureOptions(SDK 23 的 kit 入口导出这两个名字)');
  assert.ok(md.includes("const opts: MeasureOptions = { textContent: t.text, fontSize: Metrics.fontProse }"), '链接文字的宽用正文的同一个字号量(Metrics.fontProse)');
  assert.ok(md.includes("tipSchedule(t.url, linkAnchor(box, i, Metrics.proseLH, MeasureText.measureText(opts)))"), '锚点 = 整段矩形经 linkAnchor 收窄(行高用 Metrics.proseLH)');
  assert.ok(!md.includes("tipSchedule(t.url, a)"), '不再把整段矩形原样交给 tipSchedule');
});
