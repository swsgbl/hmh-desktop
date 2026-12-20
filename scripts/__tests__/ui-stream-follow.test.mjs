/**
 * NARROW4:「有新内容」胶囊的两条规则(蓝本 §5.11 —— 贴底跟随;用户上滚后不再跟随,底部居中出现玻璃胶囊)。
 * 纯逻辑,不起界面;端到端(真滚动、真 ResizeObserver)由验收驱动 main-narrow 的会话那一遍断言。规则的出处:renderer/src/stream-follow.ts、components/ChatStream.tsx。
 * 数字出处:820×640 那一遍仪器日志(.hm-tmp/narrow4/pilllog.jsonl,2026-12-19 05:57)—— 跑完那一帧离底 44px;空状态在底部抽屉那一档只超出视口几个像素。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOTTOM_SLACK, lightsNewContent, resizeFollows } from '../../apps/desktop/renderer/src/stream-follow.ts';

test('贴底阈值还是 40px(没有改既有的阈值)', () => {
  assert.equal(BOTTOM_SLACK, 40);
});

test('新内容:还贴底(没有人滚过)→ 不亮胶囊', () => {
  assert.equal(lightsNewContent(true), false);
});

test('新内容:用户上滚之后 → 亮胶囊', () => {
  assert.equal(lightsNewContent(false), true);
});

test('视口尺寸变化:原来贴底、离底 44px(跑完那一帧内容与视口同时变)→ 跟着到底', () => {
  assert.equal(resizeFollows(true, 44), true);
});

test('视口尺寸变化:原来贴底、离底 39px(阈值以内)→ 不动它', () => {
  assert.equal(resizeFollows(true, 39), false);
});

test('视口尺寸变化:原来贴底、离底 7px(空状态只超出视口几个像素)→ 不推到底', () => {
  assert.equal(resizeFollows(true, 7), false);
});

test('视口尺寸变化:原来贴底、内容放得下(离底 0 或负数)→ 不动它', () => {
  assert.equal(resizeFollows(true, 0), false);
  assert.equal(resizeFollows(true, -20), false);
});

test('视口尺寸变化:已经离开底部 → 不跟着到底(只重新量)', () => {
  assert.equal(resizeFollows(false, 44), false);
  assert.equal(resizeFollows(false, 200), false);
});

test('ChatStream 用的是这两条规则:新内容那一段按 lightsNewContent 分支,ResizeObserver 按 resizeFollows(贴底标记, 离底距离)分支', () => {
  const src = readFileSync(new URL('../../apps/desktop/renderer/src/components/ChatStream.tsx', import.meta.url), 'utf8');
  assert.match(src, /if \(lightsNewContent\(stick\.current\)\) setUnread\(true\); else pinToBottom\(\);/);
  assert.match(src, /if \(el2 !== null && resizeFollows\(stick\.current, el2\.scrollHeight - el2\.scrollTop - el2\.clientHeight\)\) pinToBottom\(\); else measure\(\);/);
  assert.match(src, /const observer = new ResizeObserver[\s\S]*?\}, \[measure, pinToBottom\]\);/);
});
