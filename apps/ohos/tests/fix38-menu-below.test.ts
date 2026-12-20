// FIX-38 回归: 检查器「文件」页签工作区弹出钮的菜单位置 = Windows ui/position.ts placeFloating
//  (DEFAULT_SIDE { align:'start', side:'bottom', offset:6 }, MARGIN 8; L24-46)。
//  修前: FilesPane 写死 position({ x:4, y:22 }) → 菜单盖在按钮自己那一行(FIX-37 审查查出)。
//  修后: 菜单顶边 = 按钮底边 + 6、与按钮左缘对齐、视口四边留 8; 下方放不下才翻到上方。
// 验证机窗口内容区 1160×696, 视口高 = 696 + 工具栏 52 = 748; 弹出钮在面板右侧(FIX-37 实测窗口坐标 ≈ x 896, y 171, 高 22)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { placeMenuBelow, MENU_MARGIN, BELOW_OFFSET } from './fix38-menu-below.ts';

const here = dirname(fileURLToPath(import.meta.url));
const menu = readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', 'components', 'Menu.ets'), 'utf8').replace(/\r\n/g, '\n');
const filesPane = readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', 'components', 'FilesPane.ets'), 'utf8').replace(/\r\n/g, '\n');

const VPW = 1160, VPH = 748;          // 内容区 1160×696 + 工具栏 52
const MW = 264, MH = 83;              // AppMenu menuW 264; 3 个工作区 = 10 + 3×22 + 7 ≈ 83
const BTN = { left: 896, top: 171, bottom: 193 };   // FIX-37 实测弹出钮(窗口坐标)

test('常量 = Windows position.ts: MARGIN 8 / DEFAULT_SIDE.offset 6', () => {
  assert.equal(MENU_MARGIN, 8);
  assert.equal(BELOW_OFFSET, 6);
});

test('靠右按钮(left 896, 264 宽): 右放不下 → 左钳到 vpW-8-264 = 888; top = 按钮底边 + 6', () => {
  const p = placeMenuBelow(BTN.left, BTN.top, BTN.bottom, MW, MH, VPW, VPH);
  assert.equal(p.left, VPW - MENU_MARGIN - MW);
  assert.equal(p.left + MW, VPW - MENU_MARGIN, '菜单右缘离窗口右缘 8');
  assert.equal(p.top, BTN.bottom + BELOW_OFFSET, '菜单顶边 = 按钮底边 + 6 → 落在按钮那一行的下面');
  assert.equal(p.above, false);
  assert.ok(p.top >= BTN.bottom, '不遮按钮');
});

test('靠左按钮(left 20): 不钳位, left = 按钮左缘(与按钮左对齐)', () => {
  const p = placeMenuBelow(20, 100, 122, MW, MH, VPW, VPH);
  assert.equal(p.left, 20);
  assert.equal(p.top, 122 + BELOW_OFFSET);
  assert.equal(p.above, false);
});

test('下方够(按钮在 y 171, 菜单高 83): 下方优先, 不翻; maxH = vpH-8-top', () => {
  const p = placeMenuBelow(BTN.left, BTN.top, BTN.bottom, MW, MH, VPW, VPH);
  assert.equal(p.above, false);
  assert.equal(p.maxH, VPH - MENU_MARGIN - (BTN.bottom + BELOW_OFFSET));
});

test('下方不够、上方够(按钮底边 700, 菜单高 83, vpH 748): 翻到按钮上方, 菜单底边 = 按钮顶边 - 6', () => {
  const top = 678, bottom = 700;   // 按钮高 22
  const p = placeMenuBelow(20, top, bottom, MW, MH, VPW, VPH);
  assert.equal(p.above, true);
  assert.equal(p.top, top - BELOW_OFFSET - MH);
  assert.equal(p.top + MH, top - BELOW_OFFSET, '菜单底边 = 按钮顶边 - 6');
  assert.ok(p.top >= MENU_MARGIN);
});

test('下方不够、上方也不够(按钮贴近顶部 y 10..32, vpH 60): 不翻, top 留在按钮下方 +6(38 < vpH-8, 不钳; 与 placeFloating L42 同)', () => {
  const p = placeMenuBelow(20, 10, 32, MW, MH, VPW, 60);
  assert.equal(p.above, false, '按钮顶边 10 - 6 - 83 < 8 → 上方放不下, 不翻');
  assert.equal(p.top, 32 + BELOW_OFFSET, 'min(38, 60-8=52) = 38, 再 max(8, 38) = 38');
});

test('Menu.ets 源码: placeMenuBelow 已导出, 规则与 position.ts L24-46 同构(offset 6 / 边距 8 / 翻上守卫 / 钳位)', () => {
  assert.ok(/export function placeMenuBelow\(/.test(menu), 'placeMenuBelow exported');
  assert.ok(menu.includes('const MENU_BELOW_OFFSET = 6'), 'offset 6');
  assert.ok(menu.includes('top: anchorBottom + MENU_BELOW_OFFSET'), 'top = 按钮底边 + 6');
  assert.ok(menu.includes('if (p.top + h > vpH - MENU_MARGIN && anchorTop - MENU_BELOW_OFFSET - h >= MENU_MARGIN) {'), 'flip above guard');
  assert.ok(menu.includes('p.top = anchorTop - MENU_BELOW_OFFSET - h'), 'flip above');
  assert.ok(menu.includes('p.left = Math.max(MENU_MARGIN, Math.min(p.left, vpW - MENU_MARGIN - w))'), 'left 钳位');
  assert.ok(menu.includes('p.top = Math.max(MENU_MARGIN, Math.min(p.top, vpH - MENU_MARGIN))'), 'top 钳位');
  assert.ok(menu.includes('p.maxH = vpH - MENU_MARGIN - p.top'), 'maxH 同 placeFloating L43');
});

test('FilesPane.ets 源码: 写死的 position({ x: 4, y: 22 }) 已删, 菜单走 placeMenuBelow', () => {
  assert.ok(!filesPane.includes('.position({ x: 4, y: 22 })'), '写死位置已删');
  assert.ok(/placeMenuBelow\(/.test(filesPane), 'FilesPane 调用 placeMenuBelow');
  assert.ok(filesPane.includes('.onAreaChange('), '按钮 / 面板根用 onAreaChange 测量');
});
