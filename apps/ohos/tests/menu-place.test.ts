// FIX-12 ① 回归: 会话行右键菜单按窗口钳位(Windows ui/position.ts placeFloating + Menu.tsx maxHeight 60vh)。
//  右半边右键 → 菜单左移到窗口内(右缘 = vpW - 8), 不再伸出侧栏被中栏盖住;
//  列表底部右键 → 菜单向上翻; 靠左 → 原位(与 v7-o3-3-row-menu-light 外观一致)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { menuHeight, placeMenuPoint, rowH } from './menu-place.ts';

const here = dirname(fileURLToPath(import.meta.url));
const menu = readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', 'components', 'Menu.ets'), 'utf8').replace(/\r\n/g, '\n');

// 行菜单 5 项(重命名 / 置顶 / 导出 / 归档(分隔线在上) / 移到废纸篓)= 4×22 + (11+22) + 10 = 131
const ctxItems = [{}, {}, {}, { separatorAbove: true }, {}];
const H = menuHeight(ctxItems);

test('菜单高度: 行菜单 5 项(含 1 分隔线)= 10 + 4×22 + 33 = 131', () => {
  assert.equal(rowH({}), 22);
  assert.equal(rowH({ separatorAbove: true }), 33);
  assert.equal(rowH({ isLabel: true }), 21);
  assert.equal(H, 131);
});

test('靠左点击(x=20, y=300): 菜单原位左上角 = 点击点, 不翻不钳', () => {
  const p = placeMenuPoint(20, 300, 200, H, 1280, 852);
  assert.deepEqual(p, { left: 20, top: 300, above: false, maxH: 511 });   // 852-8-300=544 > 511 → maxH=round(852*0.6)
});

test('行右半边点击(x=250, 侧栏 264): 钳位按窗口不按侧栏 → 菜单留在点击点(伸到中栏上方, Windows 同)', () => {
  const p = placeMenuPoint(250, 300, 200, H, 1280, 852);
  assert.deepEqual(p, { left: 250, top: 300, above: false, maxH: 511 });
});

test('窗口右缘点击(x=1150): 右放不下 → 左移, 右缘 = 1280-8', () => {
  const p = placeMenuPoint(1150, 300, 200, H, 1280, 852);
  assert.equal(p.left, 1280 - 8 - 200);
  assert.equal(p.left + 200, 1272);
  assert.equal(p.above, false);
});

test('列表最底一行点击(y=780): 下方放不下 → 向上翻, 菜单底 = 点击点', () => {
  const p = placeMenuPoint(100, 780, 200, H, 1280, 852);
  assert.equal(p.above, true);
  assert.equal(p.top, 780 - H);
  assert.equal(p.top + H, 780);
});

test('上下都放不下(极小窗口 vpH=120): 不翻, top 钳到 vpH-8', () => {
  const p = placeMenuPoint(10, 60, 200, H, 1280, 120);
  assert.equal(p.above, false, 'y-h=60-131<8 → 上方放不下, 不翻');
  assert.equal(p.top, 60, 'top 钳到 min(y, vpH-8) = 60(上限不是强制贴底)');
});

test('maxH = min(下方剩余, round(vpH*0.6)) — Windows Menu.tsx L195', () => {
  const top = placeMenuPoint(10, 100, 200, H, 1280, 852);
  assert.equal(top.maxH, Math.round(852 * 0.6));
  const bottom = placeMenuPoint(10, 700, 200, H, 1280, 852);
  assert.equal(bottom.maxH, 852 - 8 - 700);
});

test('Menu.ets 源码: placeMenuPoint / menuHeight 与本文件同构(钳位 + 翻上 + 0.6)', () => {
  assert.ok(/export function placeMenuPoint\(/.test(menu), 'placeMenuPoint exported');
  assert.ok(/export function menuHeight\(/.test(menu), 'menuHeight exported');
  assert.ok(menu.includes('p.maxH = Math.min(vpH - MENU_MARGIN - p.top, Math.round(vpH * 0.6))'), 'maxH = min(下方剩余, 60vh)');
  assert.ok(menu.includes('if (p.top + h > vpH - MENU_MARGIN && y - h >= MENU_MARGIN) {'), 'flip above guard');
  assert.ok(menu.includes('p.top = y - h'), 'flip above');
  assert.ok(menu.includes('p.above = true'), 'above flag');
});
