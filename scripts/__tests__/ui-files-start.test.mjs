/**
 * POL2:「文件」页签重新开始列的地方 —— 当前工作区的根目录(空路径列的是文件系统根,得自己一层层点进来);
 * 没有工作区(列表还没到 / 当前工作区不在列表里)才是文件系统根。纯函数,不起界面;
 * 页签上的样子(面包屑是工作区路径、切换 / 添加之后列的是新的根、列不了时退回文件系统根)由验收驱动 pol2 一节断言。
 * 规则的出处:renderer/src/files-start.ts。另:添加工作区的成功提示中英各一条(i18n.ts 的 dock.addWsDone)。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fsStartPath } from '../../apps/desktop/renderer/src/files-start.ts';
import { stringsFor } from '../../apps/desktop/renderer/src/i18n.ts';

const list = (current, items) => ({ current, items: items.map(([id, path]) => ({ id, name: id, path })) });
const A = ['ws-a', 'C:\\projects\\alpha\\scripts'];
const B = ['ws-b', 'C:\\projects\\beta'];
const zh = stringsFor('zh');
const en = stringsFor('en');

test('文件页签: 工作区列表还没到(null)→ 空路径(文件系统根)', () => {
  assert.equal(fsStartPath(null), '');
});

test('文件页签: 当前工作区的路径', () => {
  assert.equal(fsStartPath(list('ws-a', [A, B])), 'C:\\projects\\alpha\\scripts');
});

test('文件页签: 切到别的工作区后是它的路径', () => {
  assert.equal(fsStartPath(list('ws-b', [A, B])), 'C:\\projects\\beta');
});

test('文件页签: 当前工作区不在列表里 → 空路径', () => {
  assert.equal(fsStartPath(list('ws-zzz', [A, B])), '');
});

test('文件页签: 列表是空的 → 空路径', () => {
  assert.equal(fsStartPath(list('', [])), '');
});

test('文件页签: 当前工作区没有路径 → 空路径', () => {
  assert.equal(fsStartPath(list('ws-c', [['ws-c', '']])), '');
});

test('词条: 添加工作区的成功提示,中英各一条', () => {
  assert.equal(zh.dock.addWsDone('demo'), '已添加工作区「demo」');
  assert.equal(en.dock.addWsDone('demo'), 'Workspace "demo" added');
});

test('词条: 原有的失败提示不变', () => {
  assert.equal(zh.dock.addWsFailed('x'), '添加工作区失败:x');
  assert.equal(en.dock.addWsFailed('x'), 'Failed to add workspace: x');
});
