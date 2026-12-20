// LOC-F3y: 切换会话后消息流不再停在上一会话的历史文字上。
//   现象(取证机, 包 63a82cf8, 2026-12-18):标题栏、检查器已换成新会话, 消息流里还是上一个会话的历史;修前仪器 20 次切换里 6 次不一致
//   (evidence/ohos/v7/f3y-switch-before.txt)。
//   机理:StreamItemsView 外层分段列表的 key = itemSegKey / toolSegKey = `sg:序号:种类:条目 id`, 而历史条目的 id 每个会话都一样
//        (h-u-N / h-a-N, replayHistory 按序号编);条目内容由 @Builder itemView 渲染(同 key 不重跑, 见该文件头)。
//        切会话时「换成新状态」与「回放历史」两次更新落在同一帧 → 列表把上一个会话的节点原样复用。
//   做法:key 前面带上会话号(StreamItemsView.keyOf)。
// 做法: 把 keyOf 的原文取出来、转译后在假对象上真跑; 分段的 key 用 tests/stream-ui-ets.ts 那份原样拷贝里的真 itemSegKey;
//   「列表按 key 复用节点」用一个小函数模拟(ForEach 的语义: 同 key 的节点留下、不重跑)。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { itemSegKey } from './stream-ui-ets.ts';
import { StreamItem } from './stream-items-ets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const view = lf(join(etsDir, 'components', 'stream', 'StreamItemsView.ets'));
const pane = lf(join(etsDir, 'pages', 'WorkspacePane.ets'));
const store = lf(join(etsDir, 'model', 'AppStore.ets'));
const TS = { compilerOptions: { target: ts.ScriptTarget.ES2020 } };
const hits = (src: string, re: RegExp): number => [...src.matchAll(new RegExp(re.source, 'g'))].length;

function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
function braces(src: string, head: string, file: string): string {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `${file} 缺 ${head}`);
  assert.equal(src.indexOf(head, at + 1), -1, `${file} 里 ${head} 不止一个`);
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
  throw new Error(`${file} 的 ${head} 没有配平`);
}
/** StreamItemsView.keyOf 的原文 → 转译 → 拿到方法(在带 sessionId 的假对象上跑) */
const keyJs = ts.transpileModule(`class T {\n${braces(view, '\n  private keyOf(', 'StreamItemsView.ets').slice(1)}\n}`, TS).outputText;
const TKey = new Function(`${keyJs}\nreturn T;`)() as new () => any;
const keyOf = (sessionId: string, k: string): string => TKey.prototype.keyOf.call({ sessionId }, k);

/** 历史条目(replayHistory 的编法: id 按序号) */
const hist = (kind: 'user' | 'assistant', n: number, text: string): StreamItem => {
  const it = new StreamItem();
  it.kind = kind;
  it.id = `${kind === 'user' ? 'h-u' : 'h-a'}-${n}`;
  it.text = text;
  return it;
};
/** 一次渲染算出来的 key 表 */
const keysOf = (sessionId: string, items: StreamItem[]): string[] => {
  const out: string[] = [];
  let si = 0;
  for (const it of items) { out.push(keyOf(sessionId, itemSegKey(si, it, '', [], []))); si += 1; }
  return out;
};
/** ForEach 的语义: 新旧 key 相同的那些节点留下(不重跑) */
const reused = (prev: string[], next: string[]): number => next.filter((k) => prev.includes(k)).length;

test('LOC-F3y keyOf: key 前面带上会话号(会话号 | 原来的 key)', () => {
  assert.equal(keyOf('sess-b', 'sg:0:user:h-u-0'), 'sess-b|sg:0:user:h-u-0');
  assert.equal(keyOf('', 'sg:0:user:h-u-0'), '|sg:0:user:h-u-0');
  assert.equal(keyOf('sess-b', 'sg:2:approval:evt-1:d:null'), 'sess-b|sg:2:approval:evt-1:d:null');
});

test('LOC-F3y 机理: 两个会话的历史条目 id 相同 → 原来的 key 相同(节点被复用, 停在上一个会话的文字上);带上会话号后每一段都不同', () => {
  const a = [hist('user', 0, 'LOC-F3D-SEND-1'), hist('assistant', 1, '……第 3 次应答。')];
  const b = [hist('user', 0, 'PROBE-SEND-1'), hist('assistant', 1, '……第 2 次应答。')];
  assert.deepEqual(keysOf('sess-a', a).map((k) => k.slice(k.indexOf('|') + 1)), ['sg:0:user:h-u-0', 'sg:1:assistant:h-a-1'], '原来的 key: 只有种类与 id');
  assert.equal(reused(keysOf('sess-a', a), keysOf('sess-b', b)), 0, '带上会话号后, 从 A 切到 B 一段都不复用');
  assert.deepEqual(keysOf('sess-a', a), ['sess-a|sg:0:user:h-u-0', 'sess-a|sg:1:assistant:h-a-1']);
  assert.deepEqual(keysOf('sess-b', b), ['sess-b|sg:0:user:h-u-0', 'sess-b|sg:1:assistant:h-a-1']);
});

test('LOC-F3y 同一个会话里 key 不因为带会话号而变(内容不变就不重建)', () => {
  const items = [hist('user', 0, 'x'), hist('assistant', 1, 'y')];
  assert.deepEqual(keysOf('sess-a', items), keysOf('sess-a', items));
});

test('LOC-F3y LOC-F3x 的接卡也盖住: B 先只有一张留着的卡, 历史回放后卡排到最后 —— 从 A 切到 B 的每一步都不复用 A 的节点', () => {
  const a = [hist('user', 0, 'LOC-F3D-SEND-1'), hist('assistant', 1, '……第 3 次应答。')];
  const card = new StreamItem();
  card.kind = 'approval';
  card.id = 'evt-approval.required-sess-b';
  card.decided = null;
  assert.equal(reused(keysOf('sess-a', a), keysOf('sess-b', [card])), 0, '第一步(只有卡)');
  assert.equal(reused(keysOf('sess-a', a), keysOf('sess-b', [hist('user', 0, 'PROBE-SEND-1'), hist('assistant', 1, '……第 2 次应答。'), card])), 0, '第二步(历史 + 卡)');
  assert.deepEqual(keysOf('sess-b', [hist('user', 0, 'PROBE-SEND-1'), hist('assistant', 1, '……第 2 次应答。'), card]),
    ['sess-b|sg:0:user:h-u-0', 'sess-b|sg:1:assistant:h-a-1', 'sess-b|sg:2:approval:evt-approval.required-sess-b:d:null']);
});

test('LOC-F3y 源码钉: 两处 ForEach 的 key 都套了 keyOf;它读的是传进来的会话号;WorkspacePane 传的是当前会话;历史条目的 id 仍按序号编', () => {
  assert.equal(hits(view, /this\.keyOf\(/), 2, 'keyOf 恰好用在外层与内层两处');
  assert.ok(view.includes('}, (s: Seg, si: number) => this.keyOf(s.item !== null ? itemSegKey(si, s.item, this.queuedId, this.openThink, this.openErr) : toolSegKey(si, s.tools, this.openIds)))'), '外层');
  assert.ok(view.includes('}, (b: ToolBlock, bi: number) => this.keyOf(`tb:${si}:${bi}:'), '内层(工具段)');
  assert.ok(view.includes('return `${this.sessionId}|${k}`'), 'keyOf 带的是会话号');
  assert.equal(hits(view, /@Watch\('onSessionChange'\) sessionId: string = ''/), 1, '会话号是传进来的属性');
  assert.ok(pane.includes('sessionId: this.activeId,'), 'WorkspacePane: 当前会话');
  assert.ok(store.includes("it.id = m.role === 'user' ? `h-u-${loaded.length}` : `h-a-${loaded.length}`"), 'replayHistory: 历史条目的 id 按序号编(所以 key 得带会话号)');
});
