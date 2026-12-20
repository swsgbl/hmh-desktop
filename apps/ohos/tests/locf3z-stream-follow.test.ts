// LOC-F3z:会话流的滚动跟随对齐 Windows NARROW4(f7a8623 的 stream-follow.ts 与 ChatStream.tsx L119–180);空状态副标题在窄窗下的文案对齐 b394d37(narrow-copy.ts)。
//   深开鸿改前(读源码, 2026-12-19):内容列的高度一变(onAreaChange)就重算「离底」, 程序跟底的每一帧滚动也重算 —— 新内容刚上屏、还没跟到底的那一刻
//   离底必然超过 40, 会被判成「用户上滚了」:那之后再来内容就亮「有新内容」、不跟随(与 Windows NARROW4 第 3 条修掉的是同一类毛病, 取证机上量到没量到见 RESUME);
//   用户滚回底部不清胶囊;视口变化不跟底;窗口宽 ≤ 820(侧栏是抽屉)时空状态副标题仍说「从左侧选择」。
// 做法:纯函数直接跑;WorkspacePane 里的八个方法原文取出来、转译后在假对象上真跑;再钉住写法与两条词。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as follow from './stream-follow-ets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const pane = lf(join(etsDir, 'pages', 'WorkspacePane.ets'));
const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const modSrc = readFileSync(join(etsDir, 'model', 'StreamFollow.ets'));
const copy = readFileSync(join(here, 'stream-follow-ets.ts'));
const TS = { compilerOptions: { target: ts.ScriptTarget.ES2020 } };

function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
function braces(src: string, head: string): string {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `WorkspacePane.ets 缺 ${head}`);
  assert.equal(src.indexOf(head, at + 1), -1, `WorkspacePane.ets 里 ${head} 不止一个`);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    const ch = src[i];
    const nx = src[i + 1];
    if (ch === '/' && nx === '/') { i = src.indexOf('\n', i); continue; }
    if (ch === '/' && nx === '*') { i = src.indexOf('*/', i) + 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { i = skipString(src, i, ch); continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
  }
  throw new Error(`WorkspacePane.ets 的 ${head} 没有配平`);
}
const method = (name: string): string => braces(pane, `\n  private ${name}(`).slice(1);

const NAMES = ['noSession', 'noteScrollSource', 'scrollY', 'updateFar', 'measureBottom', 'onViewport', 'pinToBottom', 'emptyBodyKey'];
const js = ts.transpileModule(`class T {\n${NAMES.map(method).join('\n')}\n}`, TS).outputText;

/** ScrollSource 的取值与 SDK(API 23)的声明相同:前六个是用户发的, 后两个是程序自己的 */
const SS = { DRAG: 0, FLING: 1, EDGE_EFFECT: 2, OTHER_USER_INPUT: 3, SCROLL_BAR: 4, SCROLL_BAR_FLING: 5, SCROLLER: 6, SCROLLER_ANIMATION: 7 };
type Offset = { y: number };
type Host = { self: any; edges: string[]; offset: Offset };
/** 假的面板:八个方法挂在原型的假对象上;滚动位置从 offset 读, scrollEdge 记下来 */
const build = (): Host => {
  const edges: string[] = [];
  const offset: Offset = { y: 0 };
  const T = new Function('ScrollSource', 'Edge', 'gapToBottom', 'isFarFromBottom', 'resizeFollows', `${js}\nreturn T;`)(
    SS,
    { Top: 'Top', Bottom: 'Bottom' },
    follow.gapToBottom,
    follow.isFarFromBottom,
    follow.resizeFollows,
  ) as new () => any;
  const self = new T();
  self.scroller = { currentOffset: (): { yOffset: number } => ({ yOffset: offset.y }), scrollEdge: (e: string): void => { edges.push(e); } };
  self.activeId = '';
  self.winW = 1280;
  self.userScrolling = false;
  self.composerScrolled = false;
  self.farFromBottom = false;
  self.unread = false;
  self.lastItemCount = 0;
  self.clipH = 0;
  self.contentH = 0;
  self.streamH = 0;
  return { self, edges, offset };
};

// ---- 纯函数 ----
test('LOC-F3z 纯函数的拷贝:model/StreamFollow.ets 与 tests/stream-follow-ets.ts 逐字节相同;阈值是 40', (): void => {
  assert.ok(modSrc.equals(copy), '拷贝与原件不同');
  assert.ok(!modSrc.includes('\r'), '原件里有 CR');
  assert.equal(follow.BOTTOM_SLACK, 40);
});

test('LOC-F3z 新内容要不要亮「有新内容」:只有用户上滚之后才亮;贴底就不亮(跟着到底)', (): void => {
  assert.equal(follow.lightsNewContent(false), false);
  assert.equal(follow.lightsNewContent(true), true);
});

test('LOC-F3z 视口变化要不要跟到底:原来贴底且离底 >= 40 才跟;阈值以内、视口变高、或用户已上滚就不跟', (): void => {
  for (const [far, gap, want] of [[false, 40, true], [false, 44, true], [false, 400, true], [false, 39.9, false], [false, 0, false], [false, -44, false], [true, 44, false], [true, 0, false]] as const) {
    assert.equal(follow.resizeFollows(far, gap), want, `far=${far} gap=${gap}`);
  }
});

test('LOC-F3z 离底距离 = 内容高 − 视口高 − 滚动位置(内容不足一屏时是负数)', (): void => {
  assert.equal(follow.gapToBottom(1000, 400, 560), 40);
  assert.equal(follow.gapToBottom(1000, 600, 400), 0);
  assert.equal(follow.gapToBottom(300, 500, 0), -200);
});

test('LOC-F3z 按离底距离判「已滚离」:量到了且 >= 40(恰好 40 也算离, Windows gap < 40 为贴底);没量到当贴底', (): void => {
  for (const [gap, measured, want] of [[40, true, true], [39.9, true, false], [200, true, true], [200, false, false], [-5, true, false], [0, false, false]] as const) {
    assert.equal(follow.isFarFromBottom(gap, measured), want, `gap=${gap} measured=${measured}`);
  }
});

// ---- WorkspacePane 的方法 ----
test('LOC-F3z 滚动来源:拖动 / 惯性 / 过滚 / 滚轮与键盘 / 拖滚动条是用户发的;程序自己的 scrollTo / scrollEdge 不是', (): void => {
  const h = build();
  for (const k of ['DRAG', 'FLING', 'EDGE_EFFECT', 'OTHER_USER_INPUT', 'SCROLL_BAR', 'SCROLL_BAR_FLING']) {
    h.self.noteScrollSource((SS as Record<string, number>)[k]!);
    assert.equal(h.self.userScrolling, true, k);
  }
  for (const k of ['SCROLLER', 'SCROLLER_ANIMATION']) {
    h.self.noteScrollSource((SS as Record<string, number>)[k]!);
    assert.equal(h.self.userScrolling, false, k);
  }
});

test('LOC-F3z 滚动之后:发丝线跟着滚动位置走(程序滚动也算);「已滚离」只在用户发的滚动之后才改', (): void => {
  const h = build();
  h.self.clipH = 300;
  h.self.contentH = 1000;
  h.offset.y = 100;
  h.self.userScrolling = false;   // 程序跟底途中的一帧(读数离底 600)
  h.self.updateFar();
  assert.equal(h.self.composerScrolled, true, '不在顶部 → 发丝线');
  assert.equal(h.self.farFromBottom, false, '程序滚动不改贴底标记');
  h.self.userScrolling = true;    // 用户上滚
  h.self.updateFar();
  assert.equal(h.self.farFromBottom, true);
  h.self.userScrolling = false;   // 之后程序又滚了一帧(读数离底 600)
  h.self.farFromBottom = false;
  h.self.updateFar();
  assert.equal(h.self.farFromBottom, false, '程序滚动不能把贴底改成已滚离');
  h.self.userScrolling = true;
  h.offset.y = 0.2;               // 用户滚回顶部:发丝线去掉
  h.self.updateFar();
  assert.equal(h.self.composerScrolled, false);
});

test('LOC-F3z measureBottom:离底 >= 40 判已滚离;没量到(内容高或视口高是 0)当贴底;回到贴底清「有新内容」', (): void => {
  const h = build();
  h.self.unread = true;
  h.self.measureBottom();
  assert.equal(h.self.farFromBottom, false, '没量到当贴底');
  assert.equal(h.self.unread, false, '贴底 → 清胶囊');
  h.self.clipH = 300;
  h.self.contentH = 700;
  h.offset.y = 300;               // 离底 100
  h.self.unread = true;
  h.self.measureBottom();
  assert.equal(h.self.farFromBottom, true);
  assert.equal(h.self.unread, true, '已滚离时不动胶囊');
  h.offset.y = 360;               // 离底 40
  h.self.measureBottom();
  assert.equal(h.self.farFromBottom, true, '恰好 40 算离');
  h.offset.y = 361;               // 离底 39
  h.self.measureBottom();
  assert.equal(h.self.farFromBottom, false);
  assert.equal(h.self.unread, false, '回到贴底 → 清胶囊');
  // 内容已有高度、视口还没量到(视口高是 0):当贴底(不然第一帧就被判成已滚离, 之后来的内容全亮胶囊)
  h.offset.y = 0;
  h.self.clipH = 0;
  h.self.contentH = 700;
  h.self.measureBottom();
  assert.equal(h.self.farFromBottom, false, '视口没量到当贴底');
});

test('LOC-F3z 视口变化:原来贴底且离底 >= 40 → 跟到底;阈值以内、视口变高、或用户已上滚 → 只重新量', (): void => {
  // 贴底, 视口变矮 44(输入区长高):离底 44 → 跟到底
  const a = build();
  a.self.contentH = 1000;
  a.self.clipH = 600;
  a.self.streamH = 600;
  a.offset.y = 400;
  a.self.onViewport(556);
  assert.deepEqual(a.edges, ['Bottom']);
  assert.equal(a.self.farFromBottom, false);
  assert.equal(a.self.streamH, 556);
  assert.equal(a.self.clipH, 556);
  // 贴底, 视口变高 44(输入卡变矮):离底 -44 → 不滚, 仍贴底
  const b = build();
  b.self.contentH = 1000;
  b.self.clipH = 600;
  b.offset.y = 400;
  b.self.onViewport(644);
  assert.deepEqual(b.edges, []);
  assert.equal(b.self.farFromBottom, false);
  // 贴底, 视口变矮 20:离底 20(阈值以内)→ 不滚
  const c = build();
  c.self.contentH = 1000;
  c.self.clipH = 600;
  c.offset.y = 400;
  c.self.onViewport(580);
  assert.deepEqual(c.edges, []);
  assert.equal(c.self.farFromBottom, false);
  // 用户已上滚, 视口变矮:不抢回到底, 按新读数量
  const d = build();
  d.self.contentH = 1000;
  d.self.clipH = 600;
  d.offset.y = 0;
  d.self.farFromBottom = true;
  d.self.onViewport(500);
  assert.deepEqual(d.edges, []);
  assert.equal(d.self.farFromBottom, true);
  // 用户上滚后视口长得放得下全部内容 → 回到贴底
  const e = build();
  e.self.contentH = 1000;
  e.self.clipH = 600;
  e.offset.y = 0;
  e.self.farFromBottom = true;
  e.self.onViewport(1100);
  assert.deepEqual(e.edges, []);
  assert.equal(e.self.farFromBottom, false);
});

test('LOC-F3z pinToBottom:内容超过一屏滚到底, 否则回顶;贴底标记复位、胶囊熄灭;scrollEdge 抛错不往外抛', (): void => {
  const a = build();
  a.self.farFromBottom = true;
  a.self.unread = true;
  a.self.contentH = 1000;
  a.self.clipH = 600;
  a.self.pinToBottom();
  assert.deepEqual(a.edges, ['Bottom']);
  assert.equal(a.self.farFromBottom, false);
  assert.equal(a.self.unread, false);
  const b = build();
  b.self.contentH = 300;
  b.self.clipH = 600;
  b.self.pinToBottom();
  assert.deepEqual(b.edges, ['Top']);
  const c = build();
  c.self.pinToBottom();
  assert.deepEqual(c.edges, ['Top'], '还没量到 → 回顶');
  const d = build();
  d.self.scroller = { scrollEdge: (): void => { throw new Error('not attached'); } };
  assert.doesNotThrow((): void => d.self.pinToBottom());
});

test('LOC-F3z scrollY:读不到(currentOffset 抛错, 或不是数字)当 0', (): void => {
  const a = build();
  a.offset.y = 12.5;
  assert.equal(a.self.scrollY(), 12.5);
  const b = build();
  b.self.scroller = { currentOffset: (): { yOffset: string } => ({ yOffset: 'x' }) };
  assert.equal(b.self.scrollY(), 0);
  const c = build();
  c.self.scroller = { currentOffset: (): never => { throw new Error('not attached'); } };
  assert.equal(c.self.scrollY(), 0);
});

test('LOC-F3z 空状态副标题:有会话 → 输入提示;没有会话时窗口宽 <= 820(侧栏是抽屉)→「或打开会话列表」, 更宽 →「或从左侧选择」', (): void => {
  const h = build();
  h.self.activeId = 'web-1';
  assert.equal(h.self.emptyBodyKey(), 'stream.emptyBodyWithSession');
  h.self.activeId = '';
  h.self.winW = 1280;
  assert.equal(h.self.emptyBodyKey(), 'stream.emptyBody');
  h.self.winW = 821;
  assert.equal(h.self.emptyBodyKey(), 'stream.emptyBody');
  h.self.winW = 820;
  assert.equal(h.self.emptyBodyKey(), 'stream.emptyBodyNoSessionNarrow');
  h.self.winW = 560;
  assert.equal(h.self.emptyBodyKey(), 'stream.emptyBodyNoSessionNarrow');
});

// ---- 写法钉住 ----
test('LOC-F3z 写法:内容列的高度变化只记高度、不量「离底」;Scroll 上 onWillScroll 在 onDidScroll 之前;视口变化走 onViewport', (): void => {
  const col = '            this.contentH = v\n';
  assert.equal(pane.split(col).length - 1, 1, '内容列的 onAreaChange 里记高度恰好一处');
  const after = pane.slice(pane.indexOf(col), pane.indexOf(col) + 200);
  assert.ok(!after.includes('this.updateFar()'), '内容列高度变化之后不再调 updateFar');
  assert.ok(pane.includes("import { lightsNewContent, resizeFollows, gapToBottom, isFarFromBottom } from '../model/StreamFollow'\n"), 'import');
  assert.ok(!pane.includes('          this.streamH = v\n          this.clipH = v\n'), '视口高变化不再只记两个数');
  assert.equal(pane.split('          this.onViewport(v)   // LOC-F3z\n').length - 1, 1, '视口高变化走 onViewport');
  const will = pane.indexOf('.onWillScroll((_x: number, _y: number, _st: ScrollState, src: ScrollSource) => {\n        this.noteScrollSource(src)\n      })\n');
  const did = pane.indexOf('.onDidScroll((_x: number, _y: number, _st: ScrollState) => {\n');
  assert.ok(will >= 0, 'Scroll 上有 onWillScroll');
  assert.ok(did > will, 'onDidScroll 在 onWillScroll 之后');
  assert.equal(pane.split('        this.updateFar()\n      })\n').length - 1, 1, 'onDidScroll 里调 updateFar');
  assert.ok(pane.includes('if (lightsNewContent(this.farFromBottom) && n > this.lastItemCount) {'), '新内容上屏:用户上滚之后才亮');
  assert.ok(pane.includes('if (!this.farFromBottom) {\n          this.pinToBottom()\n        }'), '贴底就跟到底');
  assert.ok(!pane.includes('private static readonly BOTTOM_SLACK'), '阈值只在 StreamFollow 里');
  assert.ok(!pane.includes('dist > WorkspacePane.BOTTOM_SLACK'), '旧的量法删掉');
  assert.equal(pane.split("@StorageProp('winW') winW: number = 1280").length - 1, 1, '窗口宽(与 Index 的断点同一份)');
});

test('LOC-F3z 写法:空状态副标题走 emptyBodyKey;两条词与 Windows 相同, 原文不动', (): void => {
  assert.equal(pane.split('Text(this.L(this.emptyBodyKey()))').length - 1, 1, '副标题那一行恰好一处');
  assert.ok(!pane.includes("? 'stream.emptyBody' : 'stream.emptyBodyWithSession'"), '不再写死');
  assert.ok(i18n.includes("'stream.emptyBodyNoSessionNarrow': '新建一个会话,或打开会话列表'"), '中文');
  assert.ok(i18n.includes("'stream.emptyBodyNoSessionNarrow': 'Start a new session, or open the session list'"), '英文');
  assert.equal(i18n.split("'stream.emptyBodyNoSessionNarrow'").length - 1, 2, '两种语言各一条');
  assert.ok(i18n.includes("'stream.emptyBody': '新建一个会话,或从左侧选择'") && i18n.includes("'stream.emptyBody': 'Create a session, or pick one from the left'"), '原文不动');
});
