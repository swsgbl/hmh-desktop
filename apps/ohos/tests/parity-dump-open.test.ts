import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBounds, findSidebarSession, isOpenState } from '../scripts/parity-dump.mjs';

const node = (text: string, bounds: string, children: any[] = [], id = '') => ({ attributes: { text, bounds, id }, children });

test('O3-17 parity-dump --open: parseBounds 兼容两种 bounds 格式, 其它格式 → null', () => {
  assert.deepEqual(parseBounds('[106,42][1266,738]'), [106, 42, 1160, 696], 'ArkUI dumpLayout: [x1,y1][x2,y2]');
  assert.deepEqual(parseBounds('[125,452,148,15]'), [125, 452, 148, 15], 'parity-map 风格: [x,y,w,h]');
  assert.equal(parseBounds(''), null);
  assert.equal(parseBounds(undefined), null);
});

test('O3-17 parity-dump --open: 在原始 dump 里找侧栏会话行(标题含片段; 只认 p-root 左 270 内、根顶 +120 以下); 多行命中取最靠上', () => {
  const raw = {
    attributes: { id: 'p-root', bounds: '[106,42][1266,738]' },
    children: [
      node('新会话', '[200,19,36,15]', [], 'tip-title'),            // 标题组: y 在根顶 +120 之上 → 不算
      node('新会话', '[125,452,148,15]'),                            // 侧栏会话行(屏幕坐标 = 相对 p-root 的 x 19, y 410)
      node('演示: 读取 README', '[125,424,148,15]'),
      node('新会话', '[900,300,100,15]'),                            // 检查器里 → x 超出侧栏 → 不算
    ],
  };
  assert.deepEqual(findSidebarSession(raw, '新会话'), { title: '新会话', bounds: [125, 452, 148, 15] });
  assert.deepEqual(findSidebarSession(raw, '演示: 读取'), { title: '演示: 读取 README', bounds: [125, 424, 148, 15] });
  assert.equal(findSidebarSession(raw, '不存在的会话'), null);
  // 片段同时命中两行 → 取最靠上的一行
  const two = { attributes: { id: 'p-root', bounds: '[0,0][1160,696]' }, children: [node('会话 B', '[10,300,100,15]'), node('会话 A', '[10,200,100,15]')] };
  assert.equal(findSidebarSession(two, '会话')?.title, '会话 A');
});

test('O3-17 parity-dump --open: isOpenState —— stream 有条目且无空态标题才算打开态', () => {
  const r = (id: string, names: string[]) => ({ id, items: names.map((n) => ({ role: 'text', name: n, bounds: [0, 0, 1, 1] })) });
  assert.equal(isOpenState({ regions: [r('stream', ['开始新会话', '描述你的任务'])] }), false, '空态');
  assert.equal(isOpenState({ regions: [r('stream', [])] }), false, '无条目');
  assert.equal(isOpenState({ regions: [r('stream', ['给代码块加一个拷贝按钮', 'read_file 1ms'])] }), true);
});
