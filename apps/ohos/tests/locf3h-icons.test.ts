// LOC-F3h:图标与 Windows 基准对齐,在真实源码上验。页面与组件是 struct,宿主机跑不了,所以读源码做接线断言;数值都是量出来的,不是抄蓝本。
// 基准(2026-12-12):Windows = wtA7 的源码 + 活的应用(假主机、浅色主题)逐个状态量的——
//   尺寸:icons.tsx IconSize = 12 | 16 | 20 | 44(默认 16);改尺寸的 CSS 只有五条(会话行操作钮 12、附件 chip 12、向导品牌图 28)。
//   描边:icons.tsx L128 一律 strokeWidth 1.75(活的应用里 10 个状态、每个 svg 都是 1.75)。
//   颜色:app.css L122 放大镜 = label-tertiary、L131 清除钮 = label-tertiary(悬停 label)、L211 .workspace-bar .hmh-icon = accent;
//        ui.css L26 .menu-check = accent、L27 .menu-icon = label-secondary;stream.css L46 .code-copy:hover = label、L60/L61 .tool-mark = green-text /
//        red-text、L69 .tool-row.group .tool-icon = accent-text。
//   选中:ui/controls.tsx L101 filled={on && t.filled};Inspector.tsx L22 files 一项 filled: true。
// 深开鸿改前(取证机第三包 c02e592e… 实测 + 读源码):工具栏四个图标钮 / 输入区 + 与发送 18、新建钮 / 菜单行 / 「+」菜单行 / 提示条 / 文件行 14、
//   「浏览」钮 12、设置关闭钮 15;16 处写了 2 / 2.25 / 2.5、空状态 44 写了 1.5;工作区条的下拉箭头是浅灰、菜单的勾是黑、「+」菜单行图标是黑;
//   LucideIcon 的 fillOpacity 写死 0 → 置顶会话的星标与「取消置顶」钮看不见;color 是普通成员 → ForEach 生成的图标(检查器页签 / 设置页签 /
//   菜单高亮行)切换后颜色不刷新(切过去的页签图标峰值对比度 127–139, Windows 选中是 210–236)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (rel: string): string => readFileSync(join(etsDir, rel), 'utf8').replace(/\r\n/g, '\n');

/** 一段原文在文件里恰好出现一次(锚点写错 / 重复都会在这里拦下) */
function once(text: string, needle: string, what: string): void {
  const n = text.split(needle).length - 1;
  assert.equal(n, 1, `${what}: 应当恰好出现 1 次, 实际 ${n} 次 —— ${needle.slice(0, 80)}`);
}

/* ---------- 整棵树 ---------- */

interface Call { file: string; line: number; code: string }
function allCalls(): Call[] {
  const out: Call[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!name.endsWith('.ets')) continue;
      const rel = relative(etsDir, p).replace(/\\/g, '/');
      if (rel === 'components/LucideIcon.ets') continue;   // 组件自己;头上的用法示例是注释
      lf(rel).split('\n').forEach((l, i) => { if (/LucideIcon\(\{/.test(l.split('//')[0])) out.push({ file: rel, line: i + 1, code: l.split('//')[0] }); });
    }
  };
  walk(etsDir);
  return out;
}

test('图标组件:颜色与「选中」是 @Prop;选中的实心填充画得出来', () => {
  const li = lf('components/LucideIcon.ets');
  once(li, "  @Prop color: ResourceColor = '#8a8a8e';\n", '颜色是 @Prop(普通成员只在创建时取一次值, ForEach 里的图标切换后不刷新)');
  once(li, '  @Prop selected: boolean = false;\n', '「选中」是 @Prop');
  once(li, "        .stroke(this.selected && this.name !== 'loader-circle' ? Color.Transparent : this.color)\n", '选中时描边透明');
  once(li, ".fillOpacity(this.selected && this.name !== 'loader-circle' ? 1 : 0)", '填充的不透明度跟着「选中」走');
  assert.ok(!li.includes('.fillOpacity(0)'), '不透明度不再写死 0(原先选中 = 描边透明 + 填充透明 = 看不见)');
  once(li, '  strokeWidth: number = 1.75;', '默认描边 1.75(= Windows icons.tsx L128)');
  once(li, "  name: string = 'square';", 'name 仍是普通成员(Windows 的「+」与「拷贝」图标不随状态换)');
});

test('整棵树:图标的调用不再写描边、尺寸只取 Windows 有的那几种', () => {
  const calls = allCalls();
  assert.ok(calls.length >= 60, `扫到的图标调用数(实际 ${calls.length})不少于 60 —— 扫描本身要有效`);
  const dead = new Set(['components/ApprovalCard.ets']);   // 死代码:只有没人路由的旧页面 SessionsPage 引用它
  const sizes = new Set([12, 16, 20, 28, 44]);   // 12 / 16 / 20 / 44 = Windows IconSize;28 = 向导品牌图的 CSS 覆盖(仓库页签的空状态没有 Windows 对应)
  const badStroke: string[] = [];
  const badSize: string[] = [];
  for (const c of calls) {
    if (dead.has(c.file)) continue;
    // 例外:会话行的加载圈 —— Windows 是 2px 边框的 CSS 圆环(.session-running-dot), 不是 lucide 图标
    if (/strokeWidth\s*:/.test(c.code) && !/name: 'loader-circle'/.test(c.code)) badStroke.push(`${c.file}:${c.line}`);
    const m = /side:\s*(\d+)/.exec(c.code);
    if (m !== null && !sizes.has(Number(m[1]))) badSize.push(`${c.file}:${c.line} side ${m[1]}`);
  }
  assert.deepEqual(badStroke, [], '还写着 strokeWidth 的图标调用');
  assert.deepEqual(badSize, [], '用了 Windows 没有的尺寸的图标调用');
});

/* ---------- 工具栏 / 输入区 ---------- */

test('工具栏:四个图标钮与新建钮的图标都是 16(Windows .icon-btn / .new-session 的图标是默认 16)', () => {
  const tb = lf('components/Toolbar.ets');
  for (const key of ['sidebar', 'inspector', 'settings', 'more']) once(tb, `key: '${key}', side: 16,`, `图标钮 ${key}`);
  assert.ok(!tb.includes('side: 18'), '工具栏里不再有 18');
  once(tb, "LucideIcon({ name: 'square-pen', side: 16, color: this.tc(Th.c.onAccent) })", '新建钮的图标 16、不写描边');
  once(tb, "LucideIcon({ name: 'square', side: 12, color: this.tc(Th.c.label) })", '停止钮的图标 12、不写描边');
});

test('输入区:「+」固定是 plus、16;发送 16;都不写描边(Windows Composer.tsx L148 / L170)', () => {
  const co = lf('components/Composer.ets');
  once(co, "LucideIcon({ name: 'plus', side: 16, color: this.tc(Th.c.label) })", '「+」');
  once(co, "LucideIcon({ name: 'arrow-up', side: 16, color: this.sendInk() })", '发送(尺寸 16; 颜色走 sendInk, 禁用态见下一条)');
  assert.ok(!co.includes("this.menuOpen ? 'x' : 'plus'"), 'Windows 的「+」菜单打开时按钮上的图标仍是 plus(不换 ×)');
  // 取证机实测(第一次装上之后):图标换成 16 之后贴着 28 宽钮的左缘 —— Row 的主轴默认靠左; Windows 是居中的
  once(co, ".width(28)\n            .height(28)\n            .justifyContent(FlexAlign.Center)   // LOC-F3h:图标在钮里居中", '「+」钮里的图标居中');
  once(co, ".width(28)\n            .height(28)\n            .justifyContent(FlexAlign.Center)   // LOC-F3h:同「+」钮", '发送钮里的图标居中');
});

test('发送钮禁用态 = 整个钮按 40% 合成到输入卡底色上(Windows composer.css L39), 不挂 .opacity', () => {
  const co = lf('components/Composer.ets');
  once(co, "import { FontStack, Th, Metrics, mix } from '../theme/Theme'", '引入 mix');
  once(co, ".linearGradient(Th.solid(this.sendBg()))", '发送钮的底色走 sendBg');
  // 取证机无损截图(第二个包):箭头 193,214,252, 只比圆(174,201,251)亮 19 级;Windows 活的应用:箭头 255,255,255, 比圆(153,202,255)亮 62 级
  assert.ok(!co.includes('.opacity(this.canSend ? 1 : 0.4)'), '禁用态不再靠整个钮的 opacity(这个平台逐节点叠: 白箭头 40% 压在已变淡的圆上)');
  once(co, "return this.tc(this.canSend ? Th.c.accent : mix(Th.c.bgElevated, Th.c.accent, 0.4))", '底色: 可用 accent / 禁用 = 输入卡底色与 accent 四六开');
  once(co, "return this.tc(this.canSend ? Th.c.onAccent : mix(Th.c.bgElevated, Th.c.onAccent, 0.4))", '图标色: 可用白 / 禁用 = 输入卡底色与白四六开');
  // 「+」钮的同类差别只有 5 级(灰底上的黑图标), 这一段不动
  once(co, ".opacity(this.noSession ? 0.4 : 1)", '「+」钮的禁用态不在这个测试的范围内(仍是 opacity)');
});

test('mix:按权重混合两个 #RRGGBB —— 从源码里取出来跑, 对证 Windows 活的应用上量到的像素', () => {
  const th = lf('theme/Theme.ets');
  const m = /export function mix\([\s\S]*?\n\}/.exec(th);
  assert.ok(m, 'Theme.ets 里找不到 mix');
  // 把 ArkTS 的类型标注剥掉后执行(同 tests/toolbar-biz.test.ts 的做法)
  const fromSrc = new Function(m[0].replace(/: (string|number)\b/g, '').replace('export function', 'function') + '\nreturn mix;')() as (back: string, front: string, t: number) => string;
  // 浅色:输入卡底色 #ffffff(bg-elevated);禁用的圆 = 白与 accent 四六开 → Windows 活的应用上量到 (153, 202, 255);
  //   箭头 = 白 → 峰值 255,255,255(icons2-insession 那张)
  assert.equal(fromSrc('#ffffff', '#007aff', 0.4), '#99caff', '153,202,255');
  assert.equal(fromSrc('#ffffff', '#ffffff', 0.4), '#ffffff', '白压白还是白 —— Windows 上禁用时的箭头就是纯白');
  // 两头与中点
  assert.equal(fromSrc('#000000', '#ffffff', 0), '#000000', 't = 0 → back');
  assert.equal(fromSrc('#000000', '#ffffff', 1), '#ffffff', 't = 1 → front');
  assert.equal(fromSrc('#000000', '#ffffff', 0.5), '#808080', '127.5 四舍五入成 128');
  // 深色令牌(Theme.ets darkVals:输入卡底色 #2c2c2e、accent #0a84ff):按令牌推算, 没在深色下实测
  assert.equal(fromSrc('#2c2c2e', '#0a84ff', 0.4), '#1e4f82', '深色下禁用的圆');
  assert.equal(fromSrc('#2c2c2e', '#ffffff', 0.4), '#808082', '深色下禁用的箭头是灰的(Windows 深色下同样是 40% 白压在深色卡片上)');
  // 带透明度的输入只看颜色部分
  assert.equal(fromSrc('#80ffffff', '#ff007aff', 0.4), '#99caff');
  // 任意输入与手算逐通道相同
  const pairs: [string, string, number][] = [['#102030', '#f0e0d0', 0.25], ['#abcdef', '#123456', 0.7]];
  for (const [a, b, t] of pairs) {
    const want = [0, 1, 2].map((i) => {
      const x = parseInt(a.slice(1 + i * 2, 3 + i * 2), 16);
      const y = parseInt(b.slice(1 + i * 2, 3 + i * 2), 16);
      return Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
    }).join('');
    assert.equal(fromSrc(a, b, t), '#' + want, `${a} + ${b} @ ${t}`);
  }
});

/* ---------- 菜单 / 提示条 ---------- */

test('菜单:图标位的图标是 16;勾是 accent(高亮行白),都不是主文字色(Windows ui.css L26-27)', () => {
  const me = lf('components/Menu.ets');
  once(me, "LucideIcon({ name: 'check', side: 12, color: this.isActive(m) ? this.tc(Th.c.onAccent) : this.tc(Th.c.accent) })", '勾');
  assert.ok(!me.includes("name: 'check', side: 12, color: this.ink(m)"), '勾不再用主文字色 / 危险色');
  once(me, "LucideIcon({ name: m.icon, side: 16, color: this.ink2(m) })", '图标位 16、label-secondary(高亮行白)');
});

test('「+」菜单行:图标 16、label2,悬停行白(Windows .menu-icon = label-secondary, 高亮行 .is-active = accent 底白字; LOC-F3k)', () => {
  const cm = lf('components/ComposerMenu.ets');
  once(cm, "LucideIcon({ name: r.icon, side: 16, color: this.tc(this.menuHover === r.id ? Th.c.onAccent : Th.c.label2) })", '「+」菜单行的图标');
  assert.ok(!cm.includes("name: r.icon, side: 14"), '不再是 14');
  once(cm, '    Row({ space: 7 }) {   // LOC-F3h:Windows ui.css L18-21 .menu-item gap 7(原先是 8)', '钮内间距 7(Windows .menu-item gap 7)');
});

test('提示条的图标是 16(Windows ui/Toast.tsx L69 默认 16)', () => {
  const to = lf('components/Toast.ets');
  once(to, "LucideIcon({ name: this.iconName(it.kind), side: 16, color: this.iconColor(it.kind) })", '提示条图标');
});

/* ---------- 右侧面板:文件 / 检查器页签 ---------- */

test('文件面板:「浏览」钮图标 16 + 钮内间距 6;「上级」是 ghost 钮不描边 + 钮内间距 6;文件行图标 16 + 右外边距 4', () => {
  const fp = lf('components/FilesPane.ets');
  once(fp, "        Row({ space: 6 }) {   // LOC-F3h:Windows app.css L61 .btn gap 6; Inspector.tsx L164 folder-plus 是默认 16(原先是 12 / 间距 4)\n" +
    "          LucideIcon({ name: 'folder-plus', side: 16, color: this.tc(Th.c.label) })\n", '「浏览」钮');
  once(fp, "        Row({ space: 6 }) {   // LOC-F3h:Windows app.css L61 .btn gap 6(arrow-up 是 size 12, 不变)\n" +
    "          LucideIcon({ name: 'arrow-up', side: 12, color: this.tc(Th.c.label) })\n", '「上级」钮:间距 6、图标 12');
  once(fp, "        .borderRadius(Metrics.radiusMd)\n        // LOC-F3h:这个钮是 .btn.ghost(app.css L72 border-color: transparent), 不描边", '「上级」钮:圆角之后就是「不描边」的说明');
  const up = fp.slice(fp.indexOf("LucideIcon({ name: 'arrow-up', side: 12"), fp.indexOf('.opacity(this.upEnabled() ? 1 : 0.4)'));
  assert.ok(up.length > 0 && up.length < 900, '「上级」钮这一段找得到');
  assert.ok(!/\.border\(/.test(up), '「上级」钮(ghost)不再描边');
  once(fp, "              LucideIcon({ name: this.isDir(e) ? 'folder' : 'file', side: 16, color: this.tc(Th.c.accent) })\n" +
    "                .margin({ right: 4 })   // LOC-F3h:Windows Inspector.tsx L179/L182 默认 16 + .hmh-icon-flow 右外边距 4(.fs-row gap 6) → 文字在图标右 26\n", '文件行');
});

test('检查器「文件」页签选中时是实心(Windows DOCK_TABS files filled: true)', () => {
  const dp = lf('pages/DockPane.ets');
  once(dp, "LucideIcon({ name: d.icon, side: 16, color: this.tab === idx ? this.tc(Th.c.label) : this.tc(Th.c.label2), selected: this.tab === idx && d.filled })", '页签图标');
});

test('设置关闭钮的 × 是 16(Windows SettingsPanel.tsx L112 默认 16)', () => {
  const sp = lf('pages/SettingsPage.ets');
  once(sp, "LucideIcon({ name: 'x', side: 16, color: this.tc(this.closeHover ? Th.c.label : Th.c.label2) })", '关闭钮');
});

/* ---------- 会话流 ---------- */

test('工具行:状态符是 green-text / red-text,分组卡图标是 accent-text(Windows stream.css L60-61 / L69)', () => {
  const tr = lf('components/stream/ToolRowCard.ets');
  once(tr, "LucideIcon({ name: 'x', side: 12, color: this.tc(Th.c.redText) })", '失败符');
  once(tr, "LucideIcon({ name: 'check', side: 12, color: this.tc(Th.c.greenText) })", '完成符');
  once(tr, "LucideIcon({ name: 'steps', side: 16, color: this.tc(Th.c.accentText) })", '分组卡图标');
  assert.ok(!/name: '(x|check)', side: 12, color: this\.tc\(Th\.c\.(red|green)\)/.test(tr), '状态符不再用填充色 red / green');
});

test('空状态的 44 图标与审批卡取默认描边(Windows 一律 1.75)', () => {
  once(lf('pages/WorkspacePane.ets'), "LucideIcon({ name: 'square-pen', side: 44, color: this.tc(Th.c.label3) })", '空状态图标(原先是 1.5, 比 Windows 细)');
  const ac = lf('components/stream/ApprovalCardV7.ets');
  once(ac, "LucideIcon({ name: 'triangle-alert', side: 20, color: this.tc(this.tone()) })", '审批卡的警示图标');
  once(ac, "LucideIcon({ name: this.decidedGranted() ? 'check' : 'x', side: 12, color: this.tc(Th.c.label2) })", '审批后的 ✓ / ×');
});

test('代码块拷贝钮:固定是 copy、label2,指针在钮上 label;不再有只给图标换 ✓ 用的 copied(Windows markdown.tsx L43 / stream.css L40-46)', () => {
  const cb = lf('components/stream/CodeBlock.ets');
  once(cb, "LucideIcon({ name: 'copy', side: 12, color: this.tc(this.copyHover ? Th.c.label : Th.c.label2) })", '拷贝图标');
  once(cb, '  @State copyHover: boolean = false', '钮自己的悬停状态');
  once(cb, '      .onHover((h: boolean) => { this.copyHover = h })', '悬停回调挂在钮上');
  assert.ok(!/copied/.test(cb.split('\n').filter((l) => !/codeCopied/.test(l)).join('\n')), 'copied 状态不在了(stream.codeCopied 是提示条文案, 留着)');
});

/* ---------- 侧栏 ---------- */

test('新令牌 label3OnFill:浅色 = 30% 黑叠在 6% 黑叠 #EBEBF0 上,深色 = 32% 白叠在 12% 白叠 #29292B 上(逐通道算出来对得上)', () => {
  const mix = (bg: number[], fg: number[], a: number): number[] => bg.map((c, i) => Math.round(c + (fg[i] - c) * a));
  const hex = (rgb: number[]): string => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  // Windows packages/ui-tokens/src/tokens.css:浅色 L49 label-tertiary 30% 黑 / L60 fill-secondary 6% 黑 / L75 #ebebf0;
  //   深色 L173 32% 白 / L180 12% 白 / L193 #29292b
  const lightExpected = hex(mix(mix([0xeb, 0xeb, 0xf0], [0, 0, 0], 0.06), [0, 0, 0], 0.30));
  const darkExpected = hex(mix(mix([0x29, 0x29, 0x2b], [255, 255, 255], 0.12), [255, 255, 255], 0.32));
  assert.equal(lightExpected, '#9b9b9e', '浅色:逐通道 235→221→155 / 240→226→158(Windows 活的应用上量到放大镜的像素是 155,155,158)');
  assert.equal(darkExpected, '#7f7f80', '深色:逐通道 41→67→127 / 43→68→128');
  const th = lf('theme/Theme.ets');
  once(th, `label3OnFill: string = '${lightExpected}'`, '浅色令牌');
  once(th, `v.label3OnFill = '${darkExpected}'`, '深色令牌');
});

test('侧栏:放大镜与清除钮静息时用 label3OnFill、聚焦白底时 label3、清除钮悬停 label;工作区条的下拉箭头是 accent(Windows app.css L122 / L131 / L211)', () => {
  const si = lf('pages/Sidebar.ets');
  once(si, "LucideIcon({ name: 'search', side: 12, color: this.tc(this.searchFocus ? Th.c.label3 : Th.c.label3OnFill) })", '放大镜');
  once(si, "LucideIcon({ name: 'x', side: 12, color: this.tc(this.clearHeld ? Th.c.label : (this.searchFocus ? Th.c.label3 : Th.c.label3OnFill)) })", '清除钮');
  once(si, "LucideIcon({ name: 'chevron-down', side: 12, color: this.tc(Th.c.accent) })", '工作区条的下拉箭头');
  assert.ok(!si.includes("LucideIcon({ name: 'chevron-down', side: 12, color: this.tc(Th.c.label3) })"), '工作区条的下拉箭头不再是 label3(Windows 实测是 rgb(0,122,255))');
});

/* ---------- 没有 Windows 对应物的两处:只统一尺寸(记给对照表) ---------- */

test('重命名行的取消钮与首页本地共享横幅的图标也是 16(这两处 Windows 没有, 记给对照表)', () => {
  once(lf('components/SessionRowItem.ets'), "Row() { LucideIcon({ name: 'x', side: 16, color: this.tc(Th.c.label3) }) }", '重命名行的取消钮');
  const ix = lf('pages/Index.ets');
  once(ix, "LucideIcon({ name: 'keyboard', side: 16, color: this.tc(Th.c.brand) })", '横幅的键盘图标');
  once(ix, "Row() { LucideIcon({ name: 'x', side: 16, color: this.tc(Th.c.text3) }) }", '横幅的关闭 ×');
});

test('会话行里的星标与尾部钮:选中行里继承标题色(Windows app.css L252 / L261), 失焦时是 label(原先 label2)', () => {
  const sr = lf('components/SessionRowItem.ets');
  // 行首的置顶星标:.session-pin = label-secondary(L251);.session-row.active .session-pin { color: inherit }(L252)→ 跟 .session-item 的文字色
  //   (聚焦 = on-accent L248, 失焦 = label L249)。Windows 活的应用上量到(icons3-pinned):失焦的选中行里星标是 rgb(0,0,0)、12×12。
  once(sr, "LucideIcon({ name: 'star', side: 12, color: this.active ? (this.winActive ? this.tc(Th.c.onAccent) : this.tc(Th.c.label)) : this.tc(Th.c.label2), selected: true })", '行首的星标');
  // 尾部四个钮:.session-export = label-secondary(L255);.session-row.active .session-export { color: inherit }(L261)→ 继承的是 .session-row 的 label(L241, 不随聚焦变)。
  //   Windows 活的应用上量到(icons3-pinnedhover / unpinned):失焦的选中行里「取消置顶」钮的星标是 rgb(0,0,0)。
  for (const n of ['star', 'download', 'archive', 'trash']) {
    const sel = n === 'star' ? ', selected: (this.pinned)' : '';
    once(sr, `LucideIcon({ name: '${n}', side: 12, color: this.active ? this.tc(Th.c.label) : this.tc(Th.c.label2)${sel} })`, `尾部钮 ${n}`);
  }
  // 图标里不再有「选中但失焦 → label2」的写法(时间的文字色不在本段)
  for (const line of sr.split('\n')) {
    if (/LucideIcon\(\{/.test(line.split('//')[0])) assert.ok(!/winActive \? this\.tc\(Th\.c\.onAccent\) : this\.tc\(Th\.c\.label2\)/.test(line), `图标还按「失焦 = label2」写: ${line.trim().slice(0, 90)}`);
  }
});
