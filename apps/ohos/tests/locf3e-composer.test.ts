// LOC-F3e:输入区(components/Composer.ets),在真实源码上验「与 Windows 的真实渲染一致」。
// 数字来自量 Windows 工作树(wtA7)现成产物的结果(.hm-tmp/vm-line/f3f/win/composer-{zh,en}-1160x691.json,假主机,中英文、有无会话都一样):
//   整体 536x101 = 上 12 + 输入卡 504x60(内边距 8,无描边)+ 间距 8 + 提示行 504x15(footnote 10/13 + 下内边距 2)+ 下 6;
//   行 488x44(底对齐、间距 8):「+」28x28(下边距 8)| 文字输入区 416x44(字体 13、行高 20、内边距 12 2)| 发送 28x28(下边距 8);
//   聚焦只换阴影(0 0 0 3px accent-fill + shadow-lg),盒子不动;文字输入区每多一行高 20,最多 200;
//   「没有模型服务」提示行 504x24(最小高 22 + 下内边距 2):图标 12 橙色、文字 callout 12/15 用 label、按钮 .btn.sm(22 高、左右 8、圆角 6)。
// 深开鸿改前(取证机实测):输入卡 66 高、内容区内缩 11(焦点环做成了 3px 的 border —— ArkUI 的 border 占布局位置);
//   文字输入区 410 宽、字体 15;提示行 14 高;整体 106;英文占位文字折成两行后整体 120。无模型提示行的文字是 footnote 10 + 橙色。
//   另:占位文字在这个平台上不跟输入框的字号(有自己的默认字号, 比 13 大), 要用 placeholderFont 单独写 —— 第一版只改了 fontSize,
//   英文占位仍然折成两行(取证机 2026-12-12 实测), 才知道有这一条。
// 页面是 struct,只能读源码做断言(与 locf3e-empty-state.test.ts 同一个办法)。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const src = lf(join(etsDir, 'components', 'Composer.ets'));
const theme = lf(join(etsDir, 'theme', 'Theme.ets'));
const lines = src.split('\n');
const count = (needle: string): number => src.split(needle).length - 1;

/** 属性链里的一行在去掉行尾注释之后的样子(行尾注释里有括号, 不去掉会把配平算乱) */
const bare = (l: string): string => l.replace(/\/\/.*$/, '').trimEnd();
/** 调试协议里的「属性链」:从含 needle 的那一行起, 到缩进回退(不再是「.xxx(」开头的属性行)为止;多行的属性体按括号配平算一项;
 *  行与行之间的注释行属于这条链。返回去掉行尾注释的文本。 */
function chain(needle: string): string {
  const at = lines.findIndex((l) => l.includes(needle));
  assert.ok(at >= 0, `找得到「${needle}」`);
  let depth = 0;
  const out: string[] = [];
  for (let i = at; i < lines.length; i++) {
    const isComment = /^\s*\/\//.test(lines[i]);
    const l = bare(lines[i]);
    if (i > at && depth === 0 && !isComment && !/^\s+\./.test(l)) break;
    if (l !== '') out.push(l);
    for (const ch of l) {
      if ('({['.includes(ch)) depth += 1;
      else if (')}]'.includes(ch)) depth -= 1;
    }
  }
  return out.join('\n');
}
/** 主题令牌的数值:Theme.ets 里「static readonly <名>: number = <值>」 */
function metric(name: string): number {
  const m = new RegExp(`static readonly ${name}: number = ([0-9.]+)`).exec(theme);
  assert.ok(m, `Theme.ets 里有 Metrics.${name}`);
  return Number(m[1]);
}

/* ---------- 文字输入区 ---------- */

test('文字输入区:字体 13、行高 20、内边距 12 2、最小 44 最大 200(Windows .composer textarea)', () => {
  const ta = chain('TextArea({ text: this.s(this.input), controller: this.taCtl, placeholder: this.placeholder() })');
  assert.ok(ta.includes('.fontSize(Metrics.fontBody)\n              .lineHeight(20)\n'), '字号用 body、紧跟着行高 20');
  assert.equal(metric('fontBody'), 13, 'body = 13');
  assert.equal(count('fontProse'), 0, '文件里不再有 prose 字号(原先是 15)');
  // 占位文字在这个平台上不跟输入框的字号(有自己的默认字号, 比 13 大):要单独写, 否则英文占位在 416 宽里折成两行(取证机 2026-12-12 实测)
  assert.ok(ta.includes('.placeholderColor(this.tc(Th.c.label3))\n              .placeholderFont({ size: Metrics.fontBody })\n              .caretColor(this.tc(Th.c.accent))\n              .backgroundColor(Color.Transparent)'), '占位文字与输入文字同字号');
  // POL1d(2027-01-01, Windows 58d9266): 没有会话时输入框照常可输入、发送即新建会话 —— 不再禁用、不再压淡(「+」附件钮仍禁用, 见 locf3h-icons)
  assert.equal(ta.includes('.enabled(!this.noSession)'), false, '无会话时输入框不再禁用');
  assert.equal(ta.includes('.opacity(this.noSession ? 0.5 : 1)'), false, '无会话时输入框不再压淡');
  assert.ok(ta.includes('.padding({ left: 2, right: 2, top: 12, bottom: 12 })'), '内边距 12 2');
  assert.ok(ta.includes('.constraintSize({ minHeight: 44, maxHeight: 200 })'), '最小 44、最大 200');
  assert.ok(ta.includes('.layoutWeight(1)'), '占满「+」与发送钮之间');
});

/* ---------- 输入卡与焦点环 ---------- */

const CARD_PAD = "        .padding({ left: 8, right: 8, top: 8, bottom: 8 })\n";

test('输入卡:四周内边距 8、圆角 18、没有描边 —— 焦点环用 outline(画在盒子外面, 不占布局位置)', () => {
  assert.equal(count(CARD_PAD), 1, '输入卡的内边距那一行只有一条');
  const card = chain(".padding({ left: 8, right: 8, top: 8, bottom: 8 })");
  assert.ok(card.includes('.borderRadius(18)'), '圆角 18');
  // LOC-F3g:焦点环看 cardFocus()(输入区聚焦 或 引用选择器的搜索框聚焦, 同 Windows :focus-within); 细节在 locf3g-att-picker.test.ts 里验
  assert.ok(card.includes(".outline({ width: 3, color: this.cardFocus() ? this.tc(Th.c.accentFill) : Color.Transparent })"), '焦点环:聚焦时 3px accent-fill, 否则透明');
  assert.equal((card.match(/\.border\(/g) ?? []).length, 0, '输入卡不再用 border(border 占布局位置: 卡片会比 Windows 高 6、内容区左右各窄 3)');
  assert.equal(count('.border({ width: 3,'), 0, '文件里不再有 3px 的 border');
  assert.equal((card.match(/\.outline\(/g) ?? []).length, 1, 'outline 在输入卡这条链上只有一处(引用选择器的搜索框外层另有一处)');
  assert.ok(card.includes("? { radius: Th.shadow('lg').radius"), '聚焦时大阴影');
  assert.ok(card.includes(": { radius: Th.shadow('sm').radius"), '未聚焦时小阴影');
});

/* ---------- 提示行 ---------- */

test('提示行:footnote 10 / 行高 13 + 下内边距 2 = 15 高(Windows .composer-hint)', () => {
  const hint = chain("Text(this.L(this.busy ? 'comp.hintBusy' : (this.enterSends ? 'comp.hint' : 'comp.hintNewline')))");
  assert.ok(hint.includes('.fontSize(Metrics.fontFootnote)\n        .lineHeight(Metrics.footnoteLH)'), 'footnote + 行高 13');
  assert.equal(metric('fontFootnote'), 10, 'footnote = 10');
  assert.equal(metric('footnoteLH'), 13, 'footnote 行高 = 13');
  assert.ok(hint.includes('.padding({ bottom: 2 })'), '下内边距 2');
  assert.ok(hint.includes('.textAlign(TextAlign.Center)'), '居中');
});

/* ---------- 没有模型服务时的提示行 ---------- */

test('无模型提示行:文字 callout 12 / 15、用 label;图标 12 橙色;按钮 22 高、左右 8、圆角 6;整行最小高 22 + 下内边距 2', () => {
  const text = chain("Text(this.L('comp.noModel'))");
  assert.ok(text.includes('.fontSize(Metrics.fontCallout)\n            .lineHeight(Metrics.calloutLH)\n            .fontColor(this.tc(Th.c.label))'), '文字: callout 12 / 15, label');
  assert.equal((text.match(/orangeText/g) ?? []).length, 0, '文字不用橙色(Windows 只有图标是橙色)');
  assert.equal(metric('fontCallout'), 12, 'callout = 12');
  assert.equal(metric('calloutLH'), 15, 'callout 行高 = 15');
  assert.ok(count("'triangle-alert', side: 12, color: this.tc(Th.c.orangeText)") === 1, '图标 12 橙色');
  const btn = chain("Button(this.L('comp.goSetup'))");
  assert.ok(btn.includes('.fontSize(Metrics.fontCallout)'), '按钮文字 callout');
  assert.ok(btn.includes('.height(Metrics.controlHSm)'), '按钮 22 高');
  assert.ok(btn.includes('.padding({ left: 8, right: 8, top: 0, bottom: 0 })'), '按钮左右内边距 8');
  assert.ok(btn.includes('.borderRadius(Metrics.radiusSm)'), '按钮圆角 6');
  assert.equal(metric('controlHSm'), 22, 'controlHSm = 22');
  assert.equal(metric('radiusSm'), 6, 'radiusSm = 6');
  assert.ok(src.includes("        .width('100%')\n        .justifyContent(FlexAlign.Center)\n        .alignItems(VerticalAlign.Center)\n        .padding({ bottom: 2 })\n        .id('composer-no-model')"), '整行居中、下内边距 2');
});

/* ---------- 整体的几何 ---------- */

test('整体的几何与 Windows 实测逐项相加一致:输入卡 60、提示行 15、整体 101;行内两个圆钮 28、下边距 8', () => {
  const grab = (block: string, re: RegExp, what: string): number[] => {
    const m = re.exec(block);
    assert.ok(m, what);
    return m.slice(1).map(Number);
  };
  const [oL, oR, oT, oB] = grab(src, /\.padding\(\{ left: (\d+), right: (\d+), top: (\d+), bottom: (\d+) \}\)\n\s+\.flexShrink\(0\)/, '外层内边距(后面紧跟 .flexShrink(0))');
  assert.deepEqual([oL, oR, oT, oB], [16, 16, 12, 6], '外层内边距 12 16 6');
  const [gap] = grab(src, /build\(\) \{\n\s+Column\(\{ space: (\d+) \}\) \{/, '外层子项间距');
  assert.equal(gap, 8, '外层子项间距 8');
  const card = chain('.padding({ left: 8, right: 8, top: 8, bottom: 8 })');
  const [cT, cB] = grab(card, /\.padding\(\{ left: (\d+), right: (\d+), top: (\d+), bottom: (\d+) \}\)/, '输入卡内边距').filter((_, i) => i >= 2);
  assert.deepEqual(cT, 8, '输入卡内边距 8');
  assert.deepEqual(cB, 8, '输入卡内边距 8');
  const [taMin] = grab(chain('TextArea({ text: this.s(this.input)'), /\.constraintSize\(\{ minHeight: (\d+), maxHeight: (\d+) \}\)/, '文字输入区的最小 / 最大高度');
  assert.equal(taMin, 44, '文字输入区最小 44');
  const grabText = (block: string, re: RegExp, what: string): string => {
    const m = re.exec(block);
    assert.ok(m, what);
    return m[1];
  };
  const hint = chain("Text(this.L(this.busy ? 'comp.hintBusy'");
  const lhToken = grabText(hint, /\.lineHeight\((\d+|Metrics\.\w+)\)/, '提示行写了行高(不写时这个平台上只有 12)');
  const hintLH = lhToken.startsWith('Metrics.') ? metric(lhToken.slice(8)) : Number(lhToken);
  const [hintPB] = grab(hint, /\.padding\(\{ bottom: (\d+) \}\)/, '提示行下内边距');
  assert.equal(hintLH, metric('footnoteLH'), '提示行行高 = footnote 令牌的行高');
  const cardH = cT + taMin + cB;
  const hintH = hintLH + hintPB;
  assert.equal(cardH, 60, '输入卡 60(Windows 实测)');
  assert.equal(hintH, 15, '提示行 15(Windows 实测)');
  assert.equal(oT + cardH + gap + hintH + oB, 101, '整体 101(Windows 实测;改前是 106)');
  // 行:「+」与发送钮 28x28、下边距 8, 底对齐
  const rowAt = lines.findIndex((l) => l.includes('// ---- 输入行(.composer-row align-end gap 8)'));
  assert.equal(lines[rowAt + 1].trim(), 'Row({ space: 8 }) {', '输入行间距 8');
  const row = lines.slice(rowAt + 1, lines.findIndex((l, k) => k > rowAt && l.trim() === '.alignItems(VerticalAlign.Bottom)') + 1).map(bare).join('\n');
  assert.ok(row.endsWith('.width(\'100%\')\n          .alignItems(VerticalAlign.Bottom)'), '输入行底对齐');
  assert.equal((row.match(/\.width\(28\)\n\s+\.height\(28\)/g) ?? []).length, 2, '两个圆钮 28x28');
  assert.equal((row.match(/\.margin\(\{ bottom: 8 \}\)/g) ?? []).length, 2, '两个圆钮下边距 8');
});
