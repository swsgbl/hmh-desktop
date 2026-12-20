// LOC-3K 回归: 工具提示的位置(深开鸿端 1:1 缺陷: 提示不在按钮正下方居中 —— 整体偏下 37px、横向压在按钮中心, 靠右的提示被窗口右缘裁掉)。
// 期望值 = 监督者按 Windows ui/Tooltip.tsx L82-85 的规则手算(下方 6px / 以钮为中心居中 / left 夹在 [8, 窗口宽-8-提示宽] / 下方放不下翻到上方)。
// 演示态窗口: 应用内容区 1160 x 696(p-root 坐标系, 系统标题栏 37px 之下)。placeTip 的 vpW / vpH 在 TipHost 里取 p-root 自己的尺寸。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { placeTip, toRootOffset, TIP_OFFSET, TIP_MARGIN } from './tip-place.ts';

const here = dirname(fileURLToPath(import.meta.url));
const tip = readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', 'components', 'Tooltip.ets'), 'utf8').replace(/\r\n/g, '\n');

test('常量: 钮底到提示顶 6px, 窗口边距 8(Windows ui/Tooltip.tsx)', () => {
  assert.equal(TIP_OFFSET, 6);
  assert.equal(TIP_MARGIN, 8);
});

test('(a) 模型钮 [914,12,92,28] 提示 62x25: 以钮为中心居中, 不夹 → left 929, top 46', () => {
  assert.deepEqual(placeTip(914, 12, 92, 28, 62, 25, 1160, 696), { left: 929, top: 46, below: true });
});

test('(b) 更多钮 [1114,8,36,36] 提示 202x25: 居中会出窗 → 右缘夹紧 left = 1160 - 8 - 202 = 950', () => {
  assert.deepEqual(placeTip(1114, 8, 36, 36, 202, 25, 1160, 696), { left: 950, top: 50, below: true });
  assert.equal(950 + 202, 1160 - 8, '提示右缘 = 窗口右缘 - 8');
});

test('(c) 新建会话钮 [52,12,91,28] 提示 183x25: 居中会出窗 → 左缘夹紧 left = 8', () => {
  assert.deepEqual(placeTip(52, 12, 91, 28, 183, 25, 1160, 696), { left: 8, top: 46, below: true });
});

test('(d) 下方放不下就翻到上方: 钮顶 629 刚好放下, 差 1px(630)就翻上去', () => {
  assert.deepEqual(placeTip(914, 629, 92, 28, 62, 25, 1160, 696), { left: 929, top: 663, below: true });   // 629+28+6+25 = 688 <= 696-8
  assert.deepEqual(placeTip(914, 630, 92, 28, 62, 25, 1160, 696), { left: 929, top: 599, below: false });  // 689 > 688 → 钮顶 - 6 - 25
});

test('(e) 提示比窗口还宽(300 > 200): 左缘以 8 为准(不为了右缘把它推成负数)', () => {
  assert.equal(placeTip(100, 100, 36, 36, 300, 25, 200, 696).left, 8);
});

test('(f) toRootOffset: 锚点是窗口内坐标(含 37px 系统标题栏)→ 减去 p-root 自己的窗口内偏移; root 为 null 时原样返回', () => {
  assert.deepEqual(toRootOffset({ x: 1114, y: 45, w: 36, h: 36 }, { x: 0, y: 37, w: 1160, h: 696 }), { x: 1114, y: 8, w: 36, h: 36 });
  assert.deepEqual(toRootOffset({ x: 1114, y: 45, w: 36, h: 36 }, null), { x: 1114, y: 45, w: 36, h: 36 });
  // LOC-3Kb (f1) p-root 的 x 偏移是 12 → 必须减掉(上面那条 root.x = 0, 「没减 x」看不出来); 锚点 92x28 不是正方形 → 高取成宽也会红
  assert.deepEqual(toRootOffset({ x: 1114, y: 45, w: 92, h: 28 }, { x: 12, y: 37, w: 1160, h: 696 }), { x: 1102, y: 8, w: 92, h: 28 });
  // LOC-3Kb (f2) root 为 null → 四个分量原样返回(x / y 都不减, 宽高各是各的)
  assert.deepEqual(toRootOffset({ x: 1114, y: 45, w: 92, h: 28 }, null), { x: 1114, y: 45, w: 92, h: 28 });
});

test('Tooltip.ets 源码: placeTip / toRootOffset 与本文件同构(下方 6 居中 / 夹边 / 翻上 / 减 p-root 偏移)', () => {
  assert.ok(/export function placeTip\(/.test(tip), 'placeTip exported');
  assert.ok(/export function toRootOffset\(/.test(tip), 'toRootOffset exported');
  assert.ok(tip.includes('const below = ay + ah + TIP_OFFSET + h <= vpH - TIP_MARGIN'), 'below = 钮底 + 6 + 提示高 <= 窗口高 - 8');
  assert.ok(tip.includes('p.left = Math.max(TIP_MARGIN, Math.min(ax + (aw - w) / 2, vpW - TIP_MARGIN - w))'), 'left = max(8, min(居中, 窗口宽 - 8 - 提示宽))');
  assert.ok(tip.includes('p.top = below ? ay + ah + TIP_OFFSET : ay - TIP_OFFSET - h'), 'top: 下方 = 钮底 + 6, 上方 = 钮顶 - 6 - 提示高');
  assert.ok(tip.includes('t.y = a.y - (root === null ? 0 : root.y)'), 'toRootOffset 减 p-root 的窗口内 y');
  assert.ok(tip.includes('t.x = a.x - (root === null ? 0 : root.x)'), 'toRootOffset 减 p-root 的窗口内 x(LOC-3Kb: 以前只盯 y, 「x 不减」漏网)');
});

test('Tooltip.ets 源码: TipAnchor.byId 语义不变 —— 仍是窗口内坐标(windowOffset); Composer.toggleMenu / Index 都在用', () => {
  // LOC-3Kb: 整行锚定 —— byId 这两行必须原样独占一行, 后面再接「 - 37」之类就红(旧的 includes('t.y = Number(r.windowOffset.y)') 连减 37 都放过)
  assert.ok(/^ {4}t\.y = Number\(r\.windowOffset\.y\)$/m.test(tip), 'byId 取 windowOffset.y(窗口内坐标, 含系统标题栏), 整行、后面不接东西');
  assert.ok(/^ {4}t\.x = Number\(r\.windowOffset\.x\)$/m.test(tip), 'byId 取 windowOffset.x(窗口内坐标), 整行、后面不接东西');
});

test('Tooltip.ets 源码: TipHost 先量后显 —— 按 id 量提示真实尺寸, 量到才显示; 旧的 onAreaChange 重算已删', () => {
  assert.ok(tip.includes(".id('tip-text')"), "Text 打 .id('tip-text')");
  assert.ok(tip.includes("getRectangleById('tip-text')"), "measure() 用 getRectangleById('tip-text') 量尺寸");
  assert.ok(tip.includes('const MEASURE_TRIES = 10'), '量不到最多重试 10 次');
  assert.ok(tip.includes('this.tries >= MEASURE_TRIES'), '到次数兜底也显示(不吞提示)');
  // LOC-3Kb: 上面那条只证明「比较还在」, 不证明兜底真的显示 —— 兜底分支必须原样在(删掉里面的 this.show() 提示就被吞掉)
  assert.ok(tip.includes('if (this.tries >= MEASURE_TRIES) {\n      this.show()\n      return\n    }'), '量不到尺寸时的兜底分支原样在: 到次数就 show() 并 return');
  // LOC-3Kb: 量到尺寸那一支也必须显示(以前没有任何断言看这几行)
  assert.ok(tip.includes('this.selfH = h\n      this.show()\n      return'), '量到尺寸那一支: 记下高就 show() 并 return');
  // LOC-3Kb: 全文件 this.show() 恰好 2 次(量到 1 次 + 兜底 1 次)—— 任何一支被删 / 被注释掉都藏不住
  assert.equal(tip.split('this.show()').length - 1, 2, 'this.show() 恰好 2 次');
  assert.ok(tip.includes('.opacity(this.ready ? 1 : 0)'), '量到尺寸前透明');
  assert.ok(tip.includes('.hitTestBehavior(HitTestMode.None)'), '提示不挡鼠标(Windows pointer-events: none)');
  assert.ok(!/\.onAreaChange\(/.test(tip), 'onAreaChange 那段已删(这台机器上它从来没生效)');
  assert.ok(!/private place\(\)/.test(tip), '旧的 place() 已删, 不留两套定位');
  assert.ok(!/fitsBelow/.test(tip), '旧的 fitsBelow 已删');
});

test('Tooltip.ets 源码: 定位视口 = p-root 的尺寸, 不是 @StorageProp winW(没人往 AppStorage 写它, 一直是默认 1280 → 靠右的提示夹不住)', () => {
  assert.ok(tip.includes('const root = TipAnchor.byId(\'p-root\')'), 'onRev 取 p-root');
  assert.ok(tip.includes('this.vpW = root === null ? this.winW : root.w'), '视口宽 = p-root 宽(取不到才回落 winW)');
  assert.ok(tip.includes('this.vpH = root === null ? this.winH : root.h'), '视口高 = p-root 高(取不到才回落 winH)');
  assert.ok(tip.includes('this.selfH, this.vpW, this.vpH)'), 'placeTip 用 vpW / vpH');
});

test('(g) 视口尺寸错了会怎样: 同一个「更多」钮, 视口宽是 @StorageProp 的默认 1280 → 不夹紧 left = 1031(提示伸出真实窗口 1160 被裁); 视口是真实的 1160 → 夹到 950', () => {
  assert.equal(placeTip(1114, 8, 36, 36, 202, 25, 1280, 696).left, 1031);
  assert.ok(1031 + 202 > 1160 - 8, '1031 起的提示右缘 1233 超出真实窗口右缘 - 8(= 1152)');
  assert.equal(placeTip(1114, 8, 36, 36, 202, 25, 1160, 696).left, 950);
});

test('Tooltip.ets 源码: ready 那行是最后一个 .opacity( —— ArkUI 同一属性连写后一次覆盖前一次, 排在主题 / 翻译依赖之后会把透明度盖成恒 1', () => {
  assert.equal(tip.lastIndexOf('.opacity(this.'), tip.indexOf('.opacity(this.ready ? 1 : 0)'));
  assert.ok(tip.indexOf('.opacity(this.ready ? 1 : 0)') < tip.indexOf('.animation({ duration: Th.dur(Motion.fast), curve: Motion.ease })'), 'ready 在 .animation() 之前(淡入的是它)');
  assert.ok(tip.indexOf('.animation({ duration: Th.dur(Motion.fast), curve: Motion.ease })') < tip.indexOf('.position({ x: this.left, y: this.top })'), '.position 在 .animation() 之后(位置不参与动画)');
});
