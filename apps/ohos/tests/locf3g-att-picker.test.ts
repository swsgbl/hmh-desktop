// LOC-F3g:引用工作区文件的选择器、附件 chip、带附件发送(Composer.ets / WorkspacePane.ets / AppStore.ets / SettingsBiz.ets / I18n.ets / Sidebar.ets),
// 在真实源码上验「与 Windows 的真实渲染、真实行为一致」。
// 数字来自量 Windows 工作树(wtA7)现成产物的结果(.hm-tmp/vm-line/f3f/win/pick-*.json、.hm-tmp/vm-line/f3g/win/pick2-*.json 与 sbsearch-*.json;
// 假主机,走真实的路:「+」→ 引用工作区文件 → 搜「a」→ 点结果 → 点 chip 的 ×;视口 1160x691,与取证机上应用的窗口同宽):
//   选择器(.att-picker 内边距 2 2 0、间距 6):搜索框 484x26(内边距 0 8、圆角 8、callout 12/15),静息 fill-secondary 底 + border 描边,
//     聚焦 bg-elevated + accent 描边 + 外圈 3px accent-fill,打开即聚焦;空查询时结果框 484x10(内边距 5、圆角 10、fill-tertiary、最高 200);
//     有结果时行高 26、宽随内容(107.3 / 114.3;内边距 3 6 3 12),file 图标 16(右外边距 4 + 间距 6),rel 等宽 12/18,很长的路径换成两行(行高 42);
//     无匹配时结果框 58(空态文字 13/16 + 内边距 16 = 48),英文「No match (path must be inside the workspace)」。
//   点选 = 加附件 + 关选择器 + 清空搜索词 + 焦点回输入框。chip 行 488x22(内边距 0 2、间距 6):chip 123.5x22「README.md」(内边距 0 4 0 9、圆角 full、
//     fill-secondary、间距 6、图标 12、文字 callout 12/15 是相对路径、× 16),× 的无障碍文字「移除附件 <相对路径>」;节点顺序 选择器 → chip → 输入行。
//   发送(App.tsx L908-925):任务体 attachments 发绝对路径、没有条数上限;自己的气泡文字 = 「@相对路径 ⏎ 正文」,去重键与等待态用正文。
//   侧栏搜索框(.search-field input)210x26:图标 12x12,静息 / 聚焦的样式同 .session-search(静息描边的令牌是 --hmh-border,对应本地的 Th.c.stroke)。
// 深开鸿改前(取证机实测 + 读源码):搜索框 28 高、圆角 6、没有描边和聚焦态,打开后焦点在工具栏第一个按钮上(打字进不去);空结果框 9 高;
//   行通栏 474、图标 14、文字省略号;点选后选择器不关;chip 只显示文件名、间距 4、单行时整块 30 高、画在选择器上面;× 的无障碍文字不带路径;
//   英文空态多了个 s;任务体发相对路径(内核按自己的进程工作目录解析,全部无效时整条任务 400)、最多 5 个、气泡不带 @ 前缀;侧栏放大镜 14、描边用 separator。
// 页面是 struct,只能读源码做断言(与 locf3e-composer.test.ts 同一个办法)。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const src = lf(join(etsDir, 'components', 'Composer.ets'));
const wp = lf(join(etsDir, 'pages', 'WorkspacePane.ets'));
const store = lf(join(etsDir, 'model', 'AppStore.ets'));
const biz = lf(join(etsDir, 'model', 'SettingsBiz.ets'));
const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const side = lf(join(etsDir, 'pages', 'Sidebar.ets'));
const theme = lf(join(etsDir, 'theme', 'Theme.ets'));

const count = (needle: string, text: string = src): number => text.split(needle).length - 1;
/** 属性行在去掉行尾注释之后的样子(行尾注释里有括号, 不去掉会把配平算乱) */
const bare = (l: string): string => l.replace(/\/\/.*$/, '').trimEnd();
/** 一段原文逐行去掉行尾注释(between 取出来的是原样, 断言不依赖注释) */
const strip = (block: string): string => block.split('\n').map(bare).join('\n');
/** 属性链(同 locf3e-composer.test.ts):从含 needle 的那一行起, 到缩进回退(不再是「.xxx(」开头的属性行)为止;多行的属性体按括号配平算一项;
 *  行与行之间的注释行属于这条链。返回去掉行尾注释的文本。 */
function chain(needle: string, text: string = src): string {
  const ls = text.split('\n');
  const at = ls.findIndex((l) => l.includes(needle));
  assert.ok(at >= 0, `找得到「${needle}」`);
  let depth = 0;
  const out: string[] = [];
  for (let i = at; i < ls.length; i++) {
    const isComment = /^\s*\/\//.test(ls[i]);
    const l = bare(ls[i]);
    if (i > at && depth === 0 && !isComment && !/^\s+\./.test(l)) break;
    if (l !== '') out.push(l);
    for (const ch of l) {
      if ('({['.includes(ch)) depth += 1;
      else if (')}]'.includes(ch)) depth -= 1;
    }
  }
  return out.join('\n');
}
/** 从含 start 的那一行起, 到(不含)之后第一行含 end 的行为止, 原样(含缩进与注释) */
function between(text: string, start: string, end: string): string {
  const ls = text.split('\n');
  const a = ls.findIndex((l) => l.includes(start));
  assert.ok(a >= 0, `找得到「${start}」`);
  const b = ls.findIndex((l, i) => i > a && l.includes(end));
  assert.ok(b > a, `「${start}」之后找得到「${end}」`);
  return ls.slice(a, b).join('\n');
}
/** 花括号体:从含 header 的那一行起, 按括号配平到闭合那一行(去掉整行注释与行尾注释) */
function body(text: string, header: string): string {
  const ls = text.split('\n');
  const a = ls.findIndex((l) => l.includes(header));
  assert.ok(a >= 0, `找得到「${header}」`);
  let depth = 0;
  const out: string[] = [];
  for (let i = a; i < ls.length; i++) {
    const l = bare(ls[i]);
    if (!/^\s*\/\//.test(ls[i])) out.push(l);
    for (const ch of l) {
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
    }
    if (depth === 0 && i > a) break;
  }
  return out.join('\n');
}
/** 主题令牌的数值:Theme.ets 里「static readonly <名>: number = <值>」 */
function metric(name: string): number {
  const m = new RegExp(`static readonly ${name}: number = ([0-9.]+)`).exec(theme);
  assert.ok(m, `Theme.ets 里有 Metrics.${name}`);
  return Number(m[1]);
}
function grab(block: string, re: RegExp, what: string): number[] {
  const m = re.exec(block);
  assert.ok(m, what);
  return m.slice(1).map(Number);
}
/** 从一段文本里取一个写法(「Metrics.xxx」或数字) */
function grabText(block: string, re: RegExp, what: string): string {
  const m = re.exec(block);
  assert.ok(m, what);
  return m[1];
}
/** 行高写的是令牌还是数字, 都给出数值 */
function len(token: string): number {
  return token.startsWith('Metrics.') ? metric(token.slice(8)) : Number(token);
}

/* ---------- 选择器的搜索框 ---------- */

const SEARCH = 'TextInput({ text: this.atQuery, placeholder:';

test('选择器的搜索框 = Windows .session-search:高 26、内边距 0 8、圆角 8、callout、占位同字号;自己不画底色和描边;带无障碍标签;占位文字与 Windows 逐字相同', () => {
  const s = chain(SEARCH);
  assert.equal(count(SEARCH), 1, '搜索框只有一处');
  assert.ok(s.includes('.height(26)'), '高 26(Windows height 26px;改前是 inputH = 28)');
  assert.ok(s.includes('.padding({ top: 0, bottom: 0, left: 8, right: 8 })'), '内边距 0 8(上下显式写, LOC-F3p)');
  assert.ok(s.includes('.borderRadius(Metrics.radiusMd)'), '圆角 8(改前是 radiusSm = 6)');
  assert.equal(metric('radiusMd'), 8, 'radiusMd = 8');
  assert.ok(s.includes('.fontSize(Metrics.fontCallout)'), '字号 callout');
  assert.equal(metric('fontCallout'), 12, 'callout = 12');
  assert.ok(s.includes('.placeholderFont({ size: Metrics.fontCallout })'), '占位文字同字号(这个平台上占位文字不跟输入框的字号)');
  assert.ok(s.includes('.placeholderColor(this.tc(Th.c.label3))'), '占位文字 label-tertiary');
  assert.ok(s.includes('.caretColor(this.tc(Th.c.accent))'), '光标 accent');
  assert.ok(s.includes('.backgroundColor(Color.Transparent)'), '底色与描边画在外层, 自己透明');
  assert.ok(s.includes('.border({ width: 0 })'), '自己不画描边');
  assert.ok(s.includes(".accessibilityText(this.locale === 'en' ? 'Search workspace files' : '搜索工作区文件')"), '无障碍标签 = Windows attachSearchAria');
  assert.ok(s.includes("this.locale === 'en' ? 'Search workspace files… (Esc to close)' : '搜索工作区文件…(Esc 关闭)'"), '占位文字 = Windows attachSearchPh');
  assert.ok(s.includes('.onFocus(() => { this.atFocus = true })') && s.includes('.onBlur(() => { this.atFocus = false })'), '焦点进出时记下状态');
});

test('搜索框外层:静息 fill-secondary 底 + stroke 描边;聚焦 bg-elevated + accent 描边 + 外圈 3px accent-fill;高 26、圆角 8', () => {
  assert.equal(count('Stack({ alignContent: Alignment.Start }) {'), 1, '搜索框外面套了一层 Stack(且只有这一处)');
  const from = src.indexOf('Stack({ alignContent: Alignment.Start }) {');
  const around = src.slice(from, src.indexOf('if (this.atErr', from));
  const w = /\.width\('100%'\)\n {14}\.height\(26\)\n {14}\.backgroundColor\(this\.tc\(this\.atFocus \? Th\.c\.bgElevated : Th\.c\.fillSecondary\)\)\n {14}\.border\(\{ width: 1, color: this\.tc\(this\.atFocus \? Th\.c\.accent : Th\.c\.stroke\) \}\)\n {14}\.borderRadius\(Metrics\.radiusMd\)\n {14}\.outline\(\{ width: 3, color: this\.atFocus \? this\.tc\(Th\.c\.accentFill\) : Color\.Transparent \}\)/;
  assert.ok(w.test(around), '外层(顺序:宽 → 高 26 → 底色 → 描边 → 圆角 8 → 外圈), 底色 / 描边 / 外圈都跟着搜索框的焦点状态切换');
  assert.equal(count('Th.c.stroke', around), 1, '静息描边用 stroke(--hmh-border)');
  assert.equal(count('Th.c.separator', around), 0, '静息描边不是 separator');
});

/* ---------- 结果框 / 结果行 / 空态 ---------- */

const PICKER_START = '          if (this.atOpen) {';   // 带缩进: 方法 onAtOpenChange 里也有一个同文的 if
const PICKER_END = "if (this.att().length > 0) {";

test('选择器:内边距 2 2 0、间距 6;结果框最高 200、最小 10(空列表)、圆角 10、fill-tertiary、内边距 5 在 Scroll 上;内容列靠左、自己不带内边距', () => {
  const picker = between(src, PICKER_START, PICKER_END);
  assert.equal(count(PICKER_START), 1, '选择器只有一处');
  assert.ok(picker.includes('Column({ space: 6 }) {'), '间距 6(Windows .att-picker gap 6)');
  assert.ok(picker.includes('            .padding({ left: 2, right: 2, top: 2, bottom: 0 })'), '内边距 2 2 0');
  assert.ok(picker.includes('Scroll() {\n                Column({ space: 0 }) {'), '结果列表是一个 Scroll, 里面是内容列');
  // Scroll 自己的属性链在它的花括号之后(从约束那一行起);花括号里的是内容列、结果行、空态
  const sc = chain('.constraintSize({ minHeight: Metrics.menuPad * 2, maxHeight: 200 })', picker);
  assert.ok(sc.includes('.constraintSize({ minHeight: Metrics.menuPad * 2, maxHeight: 200 })'), '最高 200;最小高 = 两个内边距(这个平台上空列表的 Scroll 只有 9 高, Windows 是 10)');
  assert.ok(sc.includes('.padding(Metrics.menuPad)'), '内边距 5 在 Scroll 上(挪到内容列上试过: 列里没有子节点时连内边距都不算, 整个 Scroll 塌成 0 高)');
  assert.ok(sc.includes('.borderRadius(Metrics.radiusCard)'), '圆角 10');
  assert.ok(sc.includes('.backgroundColor(this.tc(Th.c.fillTertiary))'), 'fill-tertiary');
  assert.equal(metric('radiusCard'), 10, 'radiusCard = 10');
  assert.equal(metric('menuPad'), 5, 'menuPad = 5');
  const flat = strip(picker);
  const tail = flat.slice(flat.indexOf("                .width('100%')\n                .alignItems(HorizontalAlign.Start)"));
  assert.ok(tail.startsWith("                .width('100%')\n                .alignItems(HorizontalAlign.Start)\n              }"), '内容列自己的属性只有宽 100% 与靠左(没有内边距; 行按内容宽之后 Column 默认的居中会把行摆到中间)');
});

const ROW_START = 'ForEach(this.hits(), (rel: string) => {';

test('结果行:按内容宽(最小高 26、最宽 100%)、内边距 3 6 3 12、圆角 6;图标 16 accent(右外边距 4 + 间距 6);文字等宽 12 / 18,长路径换行不截断', () => {
  const row = strip(between(src, ROW_START, '}, (rel: string) => rel)'));
  assert.equal(count(ROW_START), 1, '结果行的循环只有一处');
  assert.ok(row.includes("LucideIcon({ name: 'file', side: 16, color: this.tc(Th.c.accent) })\n                        .margin({ right: 4 })"), '图标 16、accent、右外边距 4(Windows app.css L34 .hmh-icon-flow;改前是 14)');
  assert.equal((row.match(/strokeWidth/g) ?? []).length, 0, '图标的描边取 LucideIcon 的默认 1.75(Windows icons.tsx L128;2026-12-12 在取证机与 Windows 浅色主题各量了一遍:写 2 时墨量比 Windows 多 12%)');
  assert.ok(row.includes('Row({ space: 6 })'), '图标到文字 = 右外边距 4 + 间距 6 = 10(Windows 实测图标右缘 323 → 文字左缘 333;改前是 6)');
  assert.ok(row.includes('.fontSize(Metrics.fontCode)\n                        .lineHeight(Metrics.codeLH)\n                        .fontColor(this.tc(Th.c.label))\n                        .fontFamily(FontStack.mono)'), 'rel 等宽 12 / 18');
  assert.equal(metric('fontCode'), 12, 'code = 12');
  assert.equal(metric('codeLH'), 18, 'code 行高 = 18');
  assert.equal((row.match(/\.layoutWeight\(|\.maxLines\(|textOverflow|\.width\('100%'\)/g) ?? []).length, 0, '不撑满、不截断(Windows 的行是块级按钮, 宽随内容; 很长的路径换成两行)');
  assert.ok(row.includes(".constraintSize({ minHeight: 26, maxWidth: '100%' })"), '最小高 26、最宽到结果框内宽');
  assert.ok(row.includes('.padding({ top: 3, left: 12, bottom: 3, right: 6 })'), '内边距 3 6 3 12');
  assert.ok(row.includes('.borderRadius(Metrics.radiusSm)'), '圆角 6');
  assert.equal(metric('radiusSm'), 6, 'radiusSm = 6');
  assert.ok(row.includes('.backgroundColor(this.atHover === rel ? this.tc(Th.c.fillTertiary) : Color.Transparent)'), '悬停 fill-tertiary');
});

const HINT = "Text(this.locale === 'en' ? 'No match (path must be inside the workspace)' : '无匹配(路径必须在工作区内)')";

test('空态:body 13 / 16 + 内边距 16 = 48, label-secondary;英文文字与 Windows 逐字相同;只在有搜索词、没结果、不在搜索中时显示', () => {
  const h = chain(HINT);
  assert.equal(count(HINT), 1, '空态文字只有一处');
  assert.equal(count('No matches (path'), 0, '英文不再是 No matches(Windows i18n attachEmpty 是 No match …)');
  assert.ok(h.includes('.fontSize(Metrics.fontBody)\n                      .lineHeight(Metrics.bodyLH)\n                      .fontColor(this.tc(Th.c.label2))'), 'body 13 / 16, label-secondary(改前没设行高, 只有 15)');
  assert.equal(metric('fontBody'), 13, 'body = 13');
  assert.equal(metric('bodyLH'), 16, 'body 行高 = 16');
  assert.ok(h.includes('.padding(16)'), '内边距 16');
  assert.ok(src.includes("if (this.atQuery.trim() !== '' && this.hits().length === 0 && !this.atSearching) {"), '显示条件同 Windows(query 不是空串、没有结果)');
});

/* ---------- 焦点 ---------- */

test('打开即可打字:atOpen 由关变开就把焦点交给搜索框(Windows autoFocus;这个平台上 defaultFocus 对后插入的节点不生效);点选之后焦点回输入框', () => {
  assert.ok(src.includes("@Prop @Watch('onAtOpenChange') atOpen: boolean = false"), 'atOpen 挂了 @Watch');
  const w = body(src, 'private onAtOpenChange(): void {');
  assert.ok(w.includes('if (this.atOpen) {') && w.includes('this.focusAtSearch(3)'), '由关变开 → 要焦点(最多三次)');
  const f = body(src, 'private focusAtSearch(tries: number): void {');
  assert.ok(f.includes("focusControl.requestFocus('composer-at-search')"), '按搜索框的 id 要焦点');
  assert.ok(f.includes('if (!ok && tries > 1) {') && f.includes('this.focusAtSearch(tries - 1)'), '没要上(节点还没挂上时返回 false)就再试');
  assert.ok(f.includes('}, 30)'), '隔 30ms(等它渲染出来)');
  assert.equal(count("focusControl.requestFocus('composer-at-search')"), 1);
  assert.equal(count(".id('composer-at-search')"), 1, '搜索框的 id');
  assert.equal(count('.defaultFocus(true)'), 0, '不再靠 defaultFocus(对后插入的节点不生效:取证机实测打开后焦点仍在工具栏第一个按钮上, 打字进不了搜索框)');
  const at = src.indexOf('this.onAtPick(rel)');
  assert.ok(at >= 0, '结果行的点击里有 onAtPick');
  const around = src.slice(at - 40, at + 240);
  assert.ok(around.includes("setTimeout(() => { focusControl.requestFocus('composer-input') }, 30)"), '点选之后焦点回输入框(Windows Composer.tsx L96 taRef.focus())');
  assert.equal(count("focusControl.requestFocus('composer-input')"), 1);
});

test('输入卡的焦点环与大阴影看 cardFocus()= 文字输入区聚焦 或 搜索框聚焦(Windows .composer-card:focus-within)', () => {
  const c = body(src, 'private cardFocus(): boolean {');
  assert.ok(c.includes('return this.focused || this.atFocus'), 'cardFocus = focused || atFocus');
  assert.ok(src.includes('@State atFocus: boolean = false'), '搜索框的焦点状态');
  const card = chain('.padding({ left: 8, right: 8, top: 8, bottom: 8 })');
  assert.ok(card.includes(".outline({ width: 3, color: this.cardFocus() ? this.tc(Th.c.accentFill) : Color.Transparent })"), '焦点环看 cardFocus');
  assert.ok(card.includes(".shadow(this.cardFocus()\n          ? { radius: Th.shadow('lg').radius"), '大阴影也看 cardFocus');
  assert.equal(count('this.focused ?'), 0, '不再只看文字输入区的焦点');
});

/* ---------- 卡内顺序与附件 chip ---------- */

test('卡内顺序同 Windows Composer.tsx:选择器 → 附件 chip → 输入行', () => {
  const iP = src.indexOf(PICKER_START);
  const iC = src.indexOf(PICKER_END);
  const iR = src.indexOf('// ---- 输入行(.composer-row align-end gap 8)');
  assert.equal(count(PICKER_END), 1, 'chip 块只有一处');
  assert.ok(0 <= iP && iP < iC && iC < iR, `选择器(${iP}) → chip(${iC}) → 输入行(${iR})`);
});

test('附件 chip:间距靠 Flex 的 space(横向与换行都是 6)、容器内边距 0 2、末行后面不留空;chip 高 22、内边距 0 4 0 9、圆角 full、fill-secondary、间距 6;图标 12;文字是相对路径、callout 12 / 15;× 16', () => {
  const chips = strip(between(src, PICKER_END, '// ---- 输入行(.composer-row align-end gap 8)'));
  assert.ok(src.includes("import { LengthMetrics } from '@kit.ArkUI'"), '引入 LengthMetrics(Flex 的间距按 vp 给)');
  assert.ok(chips.includes('Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(6), cross: LengthMetrics.vp(6) } }) {'), '间距 6(Windows .att-chips gap 6px, 换行也是 6)');
  assert.ok(chips.includes('Row({ space: 6 })'), 'chip 内间距 6(改前是 4)');
  assert.equal((chips.match(/\.margin\(/g) ?? []).length, 0, 'chip 不带外边距(原先是每个 chip 下外边距 6 + 容器下内边距 2, 单行时整块 30 高; Windows 22)');
  assert.equal(count('maxWidth: 180'), 0, 'chip 文字不再封顶 180(Windows 的 chip 没有宽度上限; 取证机上 33 个字符的路径被截成了「180 + …」)');
  assert.ok(chips.includes("                .constraintSize({ maxWidth: '100%' })\n                .padding({ left: 9, right: 4 })"), 'chip 最宽到 chip 行那么宽');
  assert.ok(chips.includes('.fontColor(this.tc(Th.c.label))\n                    .flexShrink(1)\n                    .maxLines(1)'), '宽到行宽之后文字省略(Windows 这时会折行、溢出 chip)');
  assert.ok(chips.includes("            .width('100%')\n            .padding({ left: 2, right: 2 })\n          }"), '容器内边距 0 2');
  assert.ok(chips.includes('                  Text(rel)\n                    .fontSize(Metrics.fontCallout)\n                    .lineHeight(Metrics.calloutLH)\n                    .fontColor(this.tc(Th.c.label))'), '文字是相对路径(Windows 是 a.rel), callout 12 / 15');
  assert.equal(count('chipText'), 0, '不再只取文件名');
  assert.equal(metric('calloutLH'), 15, 'callout 行高 = 15');
  assert.ok(chips.includes("'file', side: 12, color: this.tc(Th.c.label2) })\n                    .flexShrink(0)"), '图标 12 label-secondary、不收缩');
  assert.equal((chips.match(/strokeWidth/g) ?? []).length, 0, 'chip 上两个图标的描边取默认的 1.75(Windows icons.tsx L128;2026-12-12 量:文件图标写 2 时墨量比 Windows 多 15%, × 写 2.25 时多 30%)');
  assert.ok(chips.includes("LucideIcon({ name: 'x', side: 12, color: this.tc(Th.c.label2) })\n                      .offset({ x: 4 })"), '× 的叉比居中偏右 4(Windows 实测:盒子 [393.53, 583, 16, 16]、叉 [399.53, 585, 12, 12] → 左 6 上 2, 右边超出盒子 2)');
  assert.ok(chips.includes('                  .width(16)\n                  .height(16)\n                  .flexShrink(0)\n                  .justifyContent(FlexAlign.Center)'), '× 16、不收缩');
  assert.ok(chips.includes('                .height(22)\n                .constraintSize({ maxWidth: \'100%\' })\n                .padding({ left: 9, right: 4 })\n                .backgroundColor(this.tc(Th.c.fillSecondary))\n                .borderRadius(Metrics.radiusFull)'), '高 22、内边距 0 4 0 9、fill-secondary、圆角 full');
  assert.ok(chips.includes('.onClick(() => this.onChipRemove(rel))'), '点 × 移除');
});

test('× 的无障碍文字带相对路径(Windows「移除附件 <相对路径>」/「Remove attachment <相对路径>」)', () => {
  assert.ok(src.includes(".accessibilityText(this.L('comp.chipAria').replace('{r}', rel))"), '用相对路径填 {r}');
  assert.equal(count("'comp.chipAria'"), 1, '词条只用在这一处');
  const dict = (name: string): string => {
    const from = i18n.indexOf(`const ${name}: Record<string, string> = {`);
    assert.ok(from >= 0, `I18n.ets 里有 ${name}`);
    return i18n.slice(from, i18n.indexOf('\n}', from));
  };
  assert.ok(dict('zh').includes("'comp.chipAria': '移除附件 {r}'"), '中文 = Windows removeAttachAria(rel)');
  assert.ok(dict('en').includes("'comp.chipAria': 'Remove attachment {r}'"), '英文 = Windows removeAttachAria(rel)');
});

/* ---------- 点选与发送(WorkspacePane / AppStore / SettingsBiz) ---------- */

test('点选一行 = 加附件(去重交给 addAttachment)+ 关选择器 + 清空结果与搜索词(Windows App.tsx L1254-1259)', () => {
  const p = body(wp, 'onAtPick: (rel: string) => {');
  assert.ok(p.includes('this.attachments = addAttachment(this.attachments, rel)'), '加附件');
  assert.ok(p.includes('this.atOpen = false'), '关选择器(改前不关: 取证机上点选之后 chip 与 8 行结果同时显示)');
  assert.ok(p.includes('this.atHits = []'), '清空结果');
  assert.ok(p.includes("this.atQuery = ''"), '清空搜索词');
});

test('任务体的 attachments 发绝对路径(Windows App.tsx L911 发 a.path):搜索结果里记下 rel → path,发送时换成 path', () => {
  assert.ok(wp.includes('private atPaths: Map<string, string> = new Map<string, string>()'), '对照表');
  const s = body(wp, 'private async doAtSearch(): Promise<void> {');
  assert.ok(s.includes("const ap = h['path']") && s.includes('this.atPaths.set(rel as string, ap)'), '搜索结果里记下绝对路径(内核 /api/fs/search 每条都给 rel 与 path)');
  assert.ok(wp.includes('body.attachments = this.attachments.map((rel: string): string => this.atPaths.get(rel) ?? rel)'), '发送时发绝对路径');
  assert.equal(count('this.attachments.slice()', wp), 0, '不再原样发相对路径(内核按自己的进程工作目录解析; 全部无效时整条任务 400)');
});

test('自己的气泡文字 = 「@相对路径 ⏎ 正文」(Windows App.tsx L924);去重键与等待态仍是正文', () => {
  assert.ok(wp.includes("const attLine = this.attachments.map((rel: string): string => '@' + rel).join(' ')"), '每个附件一个 @相对路径, 空格隔开');
  assert.ok(wp.includes("const shownText = this.attachments.length > 0 ? attLine + '\\n' + text : text"), '有附件时正文前面加一行, 没有附件就是正文');
  assert.ok(wp.includes('const uid = this.store.sendOptimistic(text, shownText)'), '上屏用显示文字');
  assert.ok(wp.indexOf('const shownText') < wp.indexOf('this.attachments = []'), '显示文字在清空附件之前算');
  const b = body(store, 'sendOptimistic(text: string, shownText: string = text): string {');
  assert.ok(b.includes('this.chat.lastSentText = text'), '去重键是正文');
  assert.ok(b.includes('text: text,'), '等待态的文字是正文');
  assert.ok(b.includes('return this.pushLocalUser(shownText)'), '上屏的是显示文字');
});

test('附件没有条数上限(Windows 只按路径去重;改前封顶 5 个、第 6 个悄悄不加)', () => {
  const f = body(biz, 'export function addAttachment(list: string[], rel: string): string[] {');
  assert.ok(f.includes("if (rel === '' || list.indexOf(rel) >= 0) {"), '只按 rel 去重');
  assert.equal((f.match(/>=\s*5|length\s*>=/g) ?? []).length, 0, '函数体里没有条数上限');
});

/* ---------- 侧栏搜索框 ---------- */

test('侧栏搜索框:图标 12;静息 fill-secondary 底 + stroke 描边(Windows --hmh-border);聚焦 bg-elevated + accent 描边 + 外圈 3px accent-fill', () => {
  // LOC-F3h:颜色跟着底色走(静息 label3OnFill / 聚焦 label3), 尺寸仍是 12
  assert.ok(side.includes("LucideIcon({ name: 'search', side: 12, color: this.tc(this.searchFocus ? Th.c.label3 : Th.c.label3OnFill) })"), '图标 12(Windows app.css L122;改前是 14); 颜色随底色(LOC-F3h)');
  assert.ok(side.includes('@State searchFocus: boolean = false'), '焦点状态');
  const inp = chain("TextInput({ placeholder: this.L('side.search'), text: this.search, controller: this.searchCtl })", side);
  // LOC-F3w3:末尾的 searchOnFocus 是补做 Ctrl+F 记下的全选, 前面的顺序不变
  assert.ok(inp.includes(".onFocus(() => { tipHide(); this.searchFocus = true; AppStorage.setOrCreate('sbSearchFocused', true); this.searchOnFocus() })"), '聚焦时记下');
  assert.ok(inp.includes(".onBlur(() => { this.searchFocus = false; AppStorage.setOrCreate('sbSearchFocused', false) })"), '失焦时记下');
  assert.ok(inp.includes('.height(26)') && inp.includes('.padding({ top: 0, bottom: 0, left: 28, right: 26 })'), '高 26、内边距 0 26 0 28 没动(上下显式写, LOC-F3p)');
  const at = side.indexOf("        .height(26)\n        .width('100%')");
  assert.ok(at >= 0, '找得到搜索框外层的属性');
  const w = side.slice(at, side.indexOf('.layoutWeight(1)', at));
  assert.ok(w.includes('.backgroundColor(this.tc(this.searchFocus ? Th.c.bgElevated : Th.c.fillSecondary))'), '底色: 静息 fill-secondary, 聚焦 bg-elevated');
  assert.ok(w.includes('.border({ width: 1, color: this.tc(this.searchFocus ? Th.c.accent : Th.c.stroke) })'), '描边: 静息 stroke(--hmh-border), 聚焦 accent');
  assert.equal(count('Th.c.separator', w), 0, '静息描边不再用 separator(8% / 10%; --hmh-border 是 12% / 16%)');
  assert.ok(w.includes('.outline({ width: 3, color: this.searchFocus ? this.tc(Th.c.accentFill) : Color.Transparent })'), '聚焦外圈 3px accent-fill');
  assert.ok(w.includes('.borderRadius(Metrics.radiusMd)'), '圆角 8');
});

/* ---------- 几何相加 ---------- */

test('几何相加与 Windows 实测一致:选择器空查询时 44 高、无匹配时 92、单行 chip 块 22、结果行最小高 26', () => {
  const [searchH] = grab(chain(SEARCH), /\.height\((\d+)\)/, '搜索框高度');
  const picker = between(src, PICKER_START, PICKER_END);
  const [gap] = grab(picker, /Column\(\{ space: (\d+) \}\) \{/, '选择器的子项间距');
  const [pl, pr, pt, pb] = grab(picker, /\.padding\(\{ left: (\d+), right: (\d+), top: (\d+), bottom: (\d+) \}\)/, '选择器的内边距');
  assert.deepEqual([pl, pr, pt, pb], [2, 2, 2, 0], '内边距 2 2 0');
  // 空查询时结果框的高度就是它的最小高度(这个平台上空列表的 Scroll 只有 9 高, 所以写了最小高 = 两个内边距)
  const cons = grabText(picker, /\.constraintSize\(\{ minHeight: (.+), maxHeight: 200 \}\)/, '结果框的最小 / 最大高度');
  const boxMin = cons === 'Metrics.menuPad * 2' ? 2 * metric('menuPad') : Number(cons);
  assert.equal(pt + searchH + gap + boxMin, 44, '选择器空查询时 44(Windows .att-picker 488x44;改前 45)');
  const h = chain(HINT);
  const hintLH = len(grabText(h, /\.lineHeight\((\d+|Metrics\.\w+)\)/, '空态写了行高'));
  const [hintPad] = grab(h, /\.padding\((\d+)\)/, '空态内边距');
  assert.equal(hintLH + 2 * hintPad, 48, '空态文字框 48(Windows .empty-hint 474x48;改前 47)');
  assert.equal(pt + searchH + gap + hintLH + 2 * hintPad + 2 * metric('menuPad'), 92, '无匹配时选择器 92(Windows 488x92;改前 93)');
  const chips = strip(between(src, PICKER_END, '// ---- 输入行(.composer-row align-end gap 8)'));
  const [chipH] = grab(chips, /\.height\((\d+)\)\n\s+\.constraintSize\(\{ maxWidth: '100%' \}\)/, 'chip 高(后面紧跟它的最大宽; × 的 16 不算)');
  assert.equal(chipH, 22, 'chip 22 高, 容器不带上下内边距、chip 不带外边距 → 单行时整块 22(Windows .att-chips 488x22;改前 30)');
  assert.equal((chips.match(/\.margin\(|padding\(\{[^}]*bottom/g) ?? []).length, 0, 'chip 块里没有外边距、没有下内边距');
  const row = strip(between(src, ROW_START, '}, (rel: string) => rel)'));
  const [rowMin] = grab(row, /\.constraintSize\(\{ minHeight: (\d+), maxWidth: '100%' \}\)/, '结果行的最小高');
  assert.equal(rowMin, 26, '结果行最小高 26');
});
