// LOC-3Ta 回归: 工具提示的覆盖面(深开鸿端 1:1 缺口: Windows 的 <Tip> 有 44 处, 深开鸿只做了 17 处)。
// 本棒补 7 处悬停提示: 输入区「+」钮 / 发送钮、设置页关闭钮 / 两个开关 / 「入口」行的值、文件页工作区下拉钮。
// 只加提示: 文案都用 model/I18n.ets 里已有的键(键名与 Windows 相同), 已有锚点的 id 不改(parity 导出靠它们)。
// 读源码做断言(设备上没有 tsx, 由宿主机跑; 写法同 tests/tip-place.test.ts)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ets = join(here, '..', 'entry', 'src', 'main', 'ets');
const read = (...p: string[]): string => readFileSync(join(ets, ...p), 'utf8').replace(/\r\n/g, '\n');

const tip = read('components', 'Tooltip.ets');
const composer = read('components', 'Composer.ets');
const settings = read('pages', 'SettingsPage.ets');
const files = read('components', 'FilesPane.ets');

test('Tooltip.ets 源码: tipHover —— 进: 锚点按 id 取, 600ms 后显示; 出 / label 为空: 收起(不显示 = Windows <Tip disabled>)', () => {
  assert.ok(/export function tipHover\(/.test(tip), 'tipHover exported');
  assert.ok(tip.includes('if (hover && label !== \'\') {'), '只有「悬停进入且 label 非空」才排显示');
  assert.ok(tip.includes('tipScheduleId(label, id)'), '锚点按 id 取(tipScheduleId)');
  assert.ok(tip.includes('tipScheduleId(label, id)\n    return\n  }\n  tipHide()'), '排了显示就 return, 其余情况(移开 / label 为空)收起');
});

test('Composer.ets 源码: 「+」钮与发送钮有提示; 文案键与 Windows 相同', () => {
  assert.ok(composer.includes("tipHover('tip-composer-add', this.L('comp.addAria'), h)"), '「+」钮: comp.addAria(Windows 这个 Tip 没有 disabled: 无会话、钮是灰的也照常显示)');
  assert.ok(composer.includes("tipHover('tip-composer-send', this.L(this.busy ? 'comp.inject' : 'comp.sendAria'), h)"), '发送钮: 任务在跑时 comp.inject, 否则 comp.sendAria(与 accessibilityText 同一个式子)');
});

test('SettingsPage.ets 源码: 关闭钮 / 两个开关 / 「入口」行的值有提示', () => {
  assert.ok(settings.includes("tipHover('settings-close', this.L('set.closeAria'), h)"), '关闭钮: set.closeAria');
  assert.ok(settings.includes("tipHover('pr-switch-set.reduceMotion', this.L('set.reduceMotion'), h)"), '减弱动效开关: set.reduceMotion');
  assert.ok(settings.includes("tipHover('pr-switch-set.reduceTransparency', this.L('set.reduceTransparency'), h)"), '减少透明度开关: set.reduceTransparency');
  assert.ok(settings.includes(".id('tip-set-runtime')"), '「入口」行的值打上 id tip-set-runtime');
  assert.ok(settings.includes("tipHover('tip-set-runtime', this.store.baseUrl, h)"), '「入口」行的值: 提示 = 这个值自己');
});

test('FilesPane.ets 源码: 工作区下拉钮有提示(dock.wsPickerTip)', () => {
  assert.ok(files.includes(".id('tip-ws-picker')"), '工作区下拉钮打上 id tip-ws-picker');
  assert.ok(files.includes("tipHover('tip-ws-picker', this.L('dock.wsPickerTip'), h)"), '工作区下拉钮: dock.wsPickerTip');
});

test('SettingsPage.ets: 关闭钮只有一个 .onHover(this.closeHover = h 恰好 1 次 —— 提示并进同一个 .onHover)', () => {
  // 同一个组件加第二个 .onHover 会覆盖前一个(悬停底色就坏了), 所以「两件事并进一行」而不是新增一行
  assert.equal(settings.split('this.closeHover = h').length - 1, 1);
});

test('七个锚点 id 在各自文件里都在(parity 导出靠它们; 已有的不改, 新加的两个也在)', () => {
  const anchors: Array<[string, string]> = [
    ['tip-composer-add', composer],
    ['tip-composer-send', composer],
    ['settings-close', settings],
    ['pr-switch-set.reduceMotion', settings],
    ['pr-switch-set.reduceTransparency', settings],
    ['tip-ws-picker', files],
    ['tip-set-runtime', settings],
  ];
  for (const [id, src] of anchors) {
    assert.ok(src.includes(`.id('${id}')`), `${id} 的 .id() 还在`);
  }
});
