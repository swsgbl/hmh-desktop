// 运行时指引卡里折叠的「详情」(POL1a 的深开鸿镜像, 2027-01-01; Windows ab25ac6 app.css .runtime-guide-details): 动作行下面一行
//   「详情」(callout、强调色文字、靠左), 默认收起; 点开才看得到「自动识别连的是哪里 / 手动指定去哪里填」。
//   文案是本平台自己的事实(启动时连本机 127.0.0.1:7788; 手动指定 = 向导的「配置远程模式」或「设置 › 内核」), 不照抄 Windows 那段
//   (PATH / npm 全局目录 / desktop-host.ts 在这个平台上都不成立)。Index.ets 是 struct, 宿主机跑不了: 读源码断言。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const index = lf(join(etsDir, 'pages', 'Index.ets'));
const count = (s: string, needle: string): number => s.split(needle).length - 1;
const values = (key: string): string[] => [...i18n.matchAll(new RegExp(`'${key.replace(/\./g, '\\.')}'(?: \\|\\| '[^']*')?: '([^']*)'`, 'g'))].map((m) => m[1]);

test('词条: 「详情」中英各一条; 说明文字写的是本平台的实际做法, 不带 Windows 才有的那些位置', () => {
  assert.deepEqual(values('guide.details'), ['详情', 'Details'], 'guide.details: zh, en');
  const text = values('guide.detailsText');
  assert.equal(text.length, 2, 'guide.detailsText: zh, en');
  for (const s of text) {
    assert.ok(s.includes('127.0.0.1:7788'), '写明自动识别连的是本机 7788');
    assert.ok(s.includes('--exposure=lan'), '写明连电脑上的运行时要开局域网暴露');
    for (const win of ['PATH 上', 'npm 全局', 'desktop-host.ts', 'hmharness-global', 'hmharness source']) {
      assert.equal(s.includes(win), false, `不带 Windows 才有的位置: ${win}`);
    }
  }
  assert.ok(text[0].includes('配置远程模式') && text[0].includes('设置 › 内核'), 'zh: 手动指定的两个入口');
  assert.ok(text[1].includes('Configure remote mode') && text[1].includes('Settings › Kernel'), 'en: the two places to point to a runtime');
});

test('指引卡: 「详情」在动作行下面、默认收起; 点开才出说明文字; 每次打开指引都从收起开始', () => {
  const at = index.indexOf('    if (this.guideOpen) {');
  const card = index.slice(at, index.indexOf('.zIndex(91)', at));
  assert.ok(at >= 0 && card.length > 400, '找到了指引卡那一段');
  assert.ok(index.includes('@State guideDetailOpen: boolean = false'), '折叠状态');
  const fold = "Text(this.L('guide.details'))";
  assert.equal(count(card, fold), 1, '「详情」一行');
  const f = card.indexOf(fold);
  const head = card.slice(f, card.indexOf('.onClick', f));
  assert.ok(head.includes('.fontSize(Metrics.fontCallout)'), 'callout 12');
  assert.ok(head.includes('.fontColor(this.tc(Th.c.accentText))'), '强调色文字(Windows .runtime-guide-details summary color: accent-text)');
  assert.ok(head.includes('.margin({ top: 12 })'), '与动作行隔 12(Windows .runtime-guide-details margin-top: 12)');
  assert.ok(card.slice(f, card.indexOf('.onClick', f) + 90).includes('.onClick(() => { this.guideDetailOpen = !this.guideDetailOpen })'), '点了切换');
  assert.ok(card.indexOf('.justifyContent(FlexAlign.End)') < f, '在动作行(右对齐那一行)的下面');
  assert.equal(count(card, 'chevron'), 0, '没有展开箭头(Windows summary list-style: none)');
  const open = card.indexOf('if (this.guideDetailOpen) {');
  assert.ok(open > f, '说明文字在「详情」之后');
  const body = card.slice(open, open + 420);
  assert.ok(body.includes("Text(this.L('guide.detailsText'))"), '点开才出的那段');
  assert.ok(body.includes('.lineHeight(Math.round(Metrics.fontCallout * 1.5))'), '行高 1.5(Windows .runtime-guide-details line-height: 1.5)');
  assert.ok(body.includes('.fontColor(this.tc(Th.c.label2))'), '次要文字色');
  assert.ok(body.includes('.margin({ top: 4 })'), '与「详情」隔 4(Windows [open] summary margin-bottom: 4)');
  assert.ok(index.includes('this.guideDetailOpen = false') && index.indexOf('this.guideDetailOpen = false') < index.indexOf('this.guideOpen = true'), '再次打开指引时收起');
});
