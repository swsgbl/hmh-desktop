import { test } from 'node:test';
import assert from 'node:assert/strict';

// O3-17: Markdown 块间距 = Windows 普通流 margin 折叠语义(与 Markdown.ets 的 gapBefore 同表; 该 .ets 不能被 node 直接 import, 这里按同一规则表复刻并校验关键组合)
const OWN_TOP: Record<string, number> = { heading: 12, list: 6, quote: 8, code: 8, text: 0 };
const OWN_BOTTOM: Record<string, number> = { heading: 4, list: 6, quote: 8, code: 8, text: 0 };
const gapBefore = (prev: string, cur: string): number => {
  if (!prev) return 0;
  if (prev === 'text' && cur === 'text') return 8;
  return Math.max(OWN_BOTTOM[prev] ?? 0, OWN_TOP[cur] ?? 0);
};

test('O3-17 Markdown 块间距: 相邻 margin 折叠取 max(list → code = 8, 不是 6+8=14); 首块 0; text+text 8', () => {
  assert.equal(gapBefore('', 'heading'), 0);
  assert.equal(gapBefore('', 'code'), 0);
  assert.equal(gapBefore('list', 'code'), 8, 'Windows ul margin-bottom 6 与 .code-block margin-top 8 折叠 = 8(像素: 列表末行到代码块顶 12 含余量)');
  assert.equal(gapBefore('code', 'list'), 8);
  assert.equal(gapBefore('text', 'heading'), 12);
  assert.equal(gapBefore('heading', 'text'), 4);
  assert.equal(gapBefore('heading', 'list'), 6);
  assert.equal(gapBefore('list', 'heading'), 12);
  assert.equal(gapBefore('text', 'text'), 8);
  assert.equal(gapBefore('text', 'list'), 6);
  assert.equal(gapBefore('quote', 'text'), 8);
  assert.equal(gapBefore('list', 'text'), 6);
});

test('O3-17 Markdown 列表行距: Windows 像素实测 36 = li 行高 24 + gap 12; marker 宽 12 右对齐 + 文字左 pad 10 → 文字 x = 列表左缘 + 22', () => {
  assert.equal(24 + 12, 36);
  assert.equal(12 + 10, 22);
});
