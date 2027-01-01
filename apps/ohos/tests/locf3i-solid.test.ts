// LOC-F3i:饱和色的纯色底改走两段同色渐变,在真实源码上验。页面与组件是 struct,宿主机跑不了,所以读源码做断言;数值都是量出来的。
// 基准(2026-12-12 晚,取证机上四个探针包 + 宿主机屏幕上的虚拟机窗口;监督者的证据 .hm-tmp/vm-line/f3p/logs/ 下的
//   attribute-probe.txt、host-screen-readout.txt、gradient-probe5.txt、gradient-animation-probe6.txt):
//   - 这台 KaihongOS 6.1 上只有 .backgroundColor 的纯色底被系统按 sRGB→Display P3 换算(线性光下 [0.8225 0.1774 0; 0.0332 0.9669 0;
//     0.0171 0.0724 0.9105],再编回 sRGB):accent 0,122,255 画出来是 52,120,246,纯红是 234,51,35,纯蓝是 0,0,245;灰与白不变。
//     fill / border / outline / 三种渐变 / 文字色 / Progress / Toggle / Checkbox / Divider 都精确。宿主机屏幕上看到的与截图逐格相同(用户看得见)。
//   - 没有全局开关:加载页面之前 setWindowColorSpace(WIDE_GAMUT),30 格读数不变。
//   - 两段同色的 linearGradient 画出来是精确的(accent = 0,122,255);圆角 / 边框 / 半透明 / 透明色 / 文字节点 / opacity / clip /
//     药丸钮 / 2px 细条 / 8px 小圆点 / outline / 压在已有的纯色底上,19 格全部符合;挂 .animation 之后中间帧是两端颜色的线性插值 —— 不丢过渡。
// 所以:能取到「饱和色」的调用点改走 .linearGradient(Th.solid(颜色));中性色(灰 / 白 / 黑加透明度)不受影响,仍用 .backgroundColor。
// 「饱和」= 令牌的色值(浅色 / 深色两套)过一遍换算,通道差 x 透明度 ≥ 3。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (rel: string): string => readFileSync(join(etsDir, rel), 'utf8').replace(/\r\n/g, '\n');

/* ---------- 系统的换算(与探针实测对证) ---------- */
const MATRIX = [[0.8225, 0.1774, 0], [0.0332, 0.9669, 0], [0.0171, 0.0724, 0.9105]];
const lin = (v: number): number => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const enc = (v: number): number => { const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return Math.round(Math.min(1, Math.max(0, c)) * 255); };
const convert = ([r, g, b]: number[]): number[] => { const l = [lin(r), lin(g), lin(b)]; return MATRIX.map((row) => enc(row[0] * l[0] + row[1] * l[1] + row[2] * l[2])); };
const rgba = (h: string): number[] => { const s = h.replace('#', ''); return s.length === 8 ? [parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16), parseInt(s.slice(6, 8), 16), parseInt(s.slice(0, 2), 16)] : [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16), 255]; };
/** 一个色值的「可见的变化」= 不透明时的最大通道差 x 透明度(半透明的先换算、再按透明度混合:探针第 12 格) */
const visibility = (h: string): number => { const a = rgba(h); const b = convert([a[0], a[1], a[2]]); return Math.max(...[0, 1, 2].map((i) => Math.abs(a[i] - b[i]))) * a[3] / 255; };
const VIS = 3;
/** 主题里每个令牌的可见的变化:浅色默认值「名字: string = '#…'」与深色改写「v.名字 = '#…'」,取大的那个 */
function tokenVisibility(text: string): Map<string, number> {
  const tokens = new Map<string, string[]>();
  for (const m of text.matchAll(/^\s*([A-Za-z0-9]+):\s*string\s*=\s*'(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8})'/gm)) { if (!tokens.has(m[1])) tokens.set(m[1], []); tokens.get(m[1])!.push(m[2]); }
  for (const m of text.matchAll(/\bv\.([A-Za-z0-9]+)\s*=\s*'(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8})'/g)) { if (!tokens.has(m[1])) tokens.set(m[1], []); const v = tokens.get(m[1])!; if (!v.includes(m[2])) v.push(m[2]); }
  const out = new Map<string, number>();
  for (const [name, vals] of tokens) out.set(name, Math.max(...vals.map(visibility)));
  return out;
}
const theme = lf('theme/Theme.ets');
const tokVis = tokenVisibility(theme);

/** 一段原文在文件里恰好出现一次 */
function once(text: string, needle: string, what: string): void {
  const n = text.split(needle).length - 1;
  assert.equal(n, 1, `${what}: 应当恰好出现 1 次, 实际 ${n} 次 —— ${needle.slice(0, 80)}`);
}

/** 文件里每一处 .backgroundColor(...) 的参数(括号配平) */
function backgroundArgs(text: string): string[] {
  const out: string[] = [];
  let i = 0;
  while ((i = text.indexOf('.backgroundColor(', i)) !== -1) {
    let depth = 0; let j = i + '.backgroundColor('.length;
    for (; j < text.length; j += 1) { const ch = text[j]; if (ch === '(') depth += 1; else if (ch === ')') { depth -= 1; if (depth < 0) break; } }
    out.push(text.slice(i + '.backgroundColor('.length, j));
    i = j;
  }
  return out;
}
function walk(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, base)); else if (e.name.endsWith('.ets')) out.push(relative(base, p).replace(/\\/g, '/'));
  }
  return out.sort();
}

/** 参数里能不能取到饱和色:引用了饱和令牌,或字面量色值本身饱和 */
function saturatedArg(arg: string): boolean {
  const toks = [...new Set([...arg.matchAll(/Th\.c\.([A-Za-z0-9]+)/g)].map((m) => m[1]))];
  if (toks.length) return Math.max(0, ...toks.map((t) => tokVis.get(t) ?? 999)) >= VIS;
  return [...arg.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{8}\b/g)].some((m) => visibility(m[0]) >= VIS);
}
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** 参数不是令牌也不是字面量、经方法 / 选项取色的调用点(人工看过:都能取到饱和色) */
const VIA_METHOD: Record<string, string[]> = {
  'components/Composer.ets': ['this.sendBg()'],
  'components/stream/ErrorCardV7.ets': ['this.chipColor(it)'],
  'pages/Wizard.ets': ['this.tc(this.stepColor(i))'],
  'components/Toolbar.ets': ['o.bg'],
};
/** 每个文件里 Th.solid 的调用点数(改前这些位置都是 .backgroundColor) */
const SOLID_SITES: Record<string, number> = {
  'components/ApprovalCard.ets': 1, 'components/CmdkPanels.ets': 1, 'components/Composer.ets': 1, 'components/ComposerMenu.ets': 1, 'components/Menu.ets': 1, 'components/SessionRowItem.ets': 1,
  'components/Toast.ets': 1, 'components/Toolbar.ets': 3, 'components/stream/ApprovalCardV7.ets': 1, 'components/stream/ErrorCardV7.ets': 1,
  'components/stream/StreamItemsView.ets': 1, 'pages/DockPane.ets': 1, 'pages/Index.ets': 2, 'pages/SessionsPage.ets': 8, 'pages/SettingsPage.ets': 2,
  // 向导 6 = 原有的 5 + 本机模式配置页的「保存并继续」(LOC-F3m 设备实测第 4 条之后直接写在 build() 里, 与 primaryBtn 同款的 accent 实底)
  'pages/Wizard.ets': 6, 'pages/WorkspacePane.ets': 4,
  // LOC-F3m 新文件:服务商 chip 的底与描边、保存钮 —— 这三处可能取到饱和色, 一开始就写 Th.solid
  //   (模型下拉钮的底是中性色 —— 平时 bg-elevated、悬停 / 按下是灰的浅染 —— 留在 .backgroundColor)
  'components/ProviderSetup.ets': 5,   // OKEY5 2026-12-31:+2(免费卡片选中的底、「免费」徽标的底)
  'components/UpdateDialog.ets': 1,     // OUPD1 2026-12-31:有新版对话框的主钮
};
// 全树还留在 .backgroundColor 的调用点:LOC-F3i 改走 Th.solid 之后是 131(166 − 35);LOC-F3m:新文件 3 处(都是中性色:输入框的白底、紧凑布局的分组底、模型下拉钮的底),
// 设置页删旧表单的字段白底与卡底 −2、加挂组件的分组底与「添加」小钮的白底 +2(20 → 20 持平), 向导删本机模式的四行旧表单 −4(14 → 10)→ 130。
// 数法同 f3m/count-bg.cjs(逐棵树数, 不看注释;2026-12-17 在叠好的沙盘树上量得 bg 130 / solid 39)。
const BG_LEFT = 133;   // OUPD1 2026-12-31:components/UpdateDialog.ets +3(遮罩下的次钮、文字钮的悬停底、卡片的底)

test('换算模型:与探针实测逐个对上(accent / 红 / 蓝 / 白 / 灰)', () => {
  assert.deepEqual(convert([0, 122, 255]), [52, 120, 246]);
  assert.deepEqual(convert([255, 0, 0]), [234, 51, 35]);
  assert.deepEqual(convert([0, 0, 255]), [0, 0, 245]);
  assert.deepEqual(convert([255, 255, 255]), [255, 255, 255]);
  assert.deepEqual(convert([99, 99, 104]), [99, 99, 104]);
  assert.deepEqual(convert([242, 242, 247]), [242, 242, 247]);
});

test('主题里的饱和令牌与非饱和令牌(可见的变化 ≥ 3 的才算饱和)', () => {
  for (const t of ['accent', 'selection', 'brand', 'brandHover', 'green', 'red', 'orange', 'danger', 'warn', 'success', 'accentActive', 'accentHover', 'planning', 'purple']) {
    assert.ok((tokVis.get(t) ?? 0) >= VIS, `${t} 应当算饱和(可见的变化 ${tokVis.get(t)})`);
  }
  for (const t of ['label', 'label2', 'label3', 'bgElevated', 'bgWindow', 'fillTertiary', 'fillSecondary', 'fillPrimary', 'separator', 'selectionUnfocused', 'onAccent', 'hairline', 'userBubble', 'bgCode']) {
    assert.ok((tokVis.get(t) ?? 0) < VIS, `${t} 不应当算饱和(可见的变化 ${tokVis.get(t)})`);
  }
  // 半透明的可见的变化 = 透明度 x 最大通道差, 与底色无关(先换算、再按透明度混合):浅色 accentFill 是 12% 的 accent → 52 x 31 / 255 = 6.3, 也算饱和;
  // 深色那套是 22%(#38…),更大 —— 令牌按两套里大的算。
  assert.ok(visibility('#1f007aff') > 6 && visibility('#1f007aff') < 7, `浅色 accentFill(12%)的可见的变化是 ${visibility('#1f007aff')}(应当在 6 到 7 之间)`);
  assert.ok(visibility('#380a84ff') > 10 && visibility('#380a84ff') < 12, `深色 accentFill(22%)的可见的变化是 ${visibility('#380a84ff')}(应当在 10 到 12 之间)`);
  assert.ok((tokVis.get('accentFill') ?? 0) >= VIS, 'accentFill 算饱和');
});

test('Th.solid:从源码里取出来跑 —— 两段同色、位置 0 和 1、angle 90,颜色原样不动', () => {
  const m = /  static solid\(c: ResourceColor\): LinearGradientOptions \{[\s\S]*?\n  \}/.exec(theme);
  assert.ok(m, 'Theme.ets 里找不到 static solid');
  // 只去掉三处类型标注(签名、colors、o), 每一处都必须命中一次;其余原样(行数不变)。留着类型标注 = 没剥干净, 跑的就不是源码里的那一段
  const strips: Array<[RegExp, string]> = [
    [/^  static solid\(c: ResourceColor\): LinearGradientOptions \{/, 'function solid(c) {'],
    [/: Array<\[ResourceColor, number\]>/, ''],
    [/const o: LinearGradientOptions =/, 'const o ='],
  ];
  let js = m![0];
  for (const [re, to] of strips) {
    assert.ok(re.test(js), `没命中: ${re}`);
    js = js.replace(re, to);
    assert.equal(re.test(js), false, `命中不止一次: ${re}`);
  }
  assert.equal(js.split('\n').length, m![0].split('\n').length, '行数变了');
  assert.equal(/[A-Za-z)]\s*:\s*(ResourceColor|LinearGradientOptions|Array|number|string)\b/.test(js), false, `剥完类型标注后还有残留:\n${js}`);
  const solid = new Function(js + '\nreturn solid;')() as (c: string) => { angle?: number; colors: [string, number][] };
  const o = solid('#007aff');
  assert.equal(o.angle, 90);
  assert.deepEqual(o.colors, [['#007aff', 0], ['#007aff', 1]]);
  assert.equal(o.colors[0][0], o.colors[1][0], '两段是同一个颜色');
  assert.deepEqual(solid('#00000000').colors, [['#00000000', 0], ['#00000000', 1]]);
  once(theme, '/**\n   * 饱和色的「不透明纯色」底。', 'Th.solid 的说明:写明为什么(系统换算)与只给饱和色用');
});

test('整棵树:.backgroundColor 的参数里不再有饱和色(能取到饱和色的都改走 Th.solid)', () => {
  const offenders: string[] = [];
  for (const rel of walk(etsDir)) {
    const text = lf(rel);
    for (const arg of backgroundArgs(text)) {
      const via = (VIA_METHOD[rel] || []).map(norm);
      if (saturatedArg(arg) || via.includes(norm(arg))) offenders.push(`${rel}: ${norm(arg).slice(0, 90)}`);
    }
  }
  assert.deepEqual(offenders, [], '这些 .backgroundColor 还能取到饱和色,会被系统换算');
});

test('整棵树:Th.solid 的调用点逐文件对上,总数 42;还留在 .backgroundColor 的 133 处里中性色原样不动', () => {
  const files = walk(etsDir);
  let solidN = 0; let bgN = 0;
  const seen = new Set<string>();
  for (const rel of files) {
    if (rel === 'theme/Theme.ets') continue;   // 定义所在的文件:说明注释里那一处「用法:.linearGradient(Th.solid(…))」不算调用点
    const text = lf(rel);
    const s = text.split('.linearGradient(Th.solid(').length - 1;
    bgN += backgroundArgs(text).length;
    if (s > 0) {
      seen.add(rel);
      assert.equal(s, SOLID_SITES[rel], `${rel} 里 Th.solid 出现 ${s} 次,清单里是 ${SOLID_SITES[rel]}`);
    }
    solidN += s;
    assert.equal(/Th\.solid\(/.test(text) && !/import\s*\{[^}]*\bTh\b[^}]*\}\s*from\s*'[^']*theme\/Theme'/.test(text), false, `${rel}: 用了 Th.solid 但没有 import Th`);
  }
  assert.deepEqual([...seen].sort(), Object.keys(SOLID_SITES).sort(), '有 Th.solid 的文件与清单不同');
  assert.equal(solidN, 42);   // LOC-F3i 的 35 + LOC-F3m 新文件的 3 + 向导本机模式的「保存并继续」1 + OKEY5 免费卡片的 2 + OUPD1 更新对话框的 1
  assert.equal(bgN, BG_LEFT);
  assert.equal(solidN + bgN, 175, 'LOC-F3i 改前的调用点总数 166 + LOC-F3m 新文件的 6(3 + 3) + 向导本机模式的「保存并继续」1 − 三个页面删掉的旧表单 4(设置页 20 → 20、向导 14 → 10)');
  // 中性色不动(别把 166 处全换掉):这几处必须还是 .backgroundColor
  const composer = lf('components/Composer.ets');
  once(composer, '.backgroundColor(this.tc(this.atFocus ? Th.c.bgElevated : Th.c.fillSecondary))', '输入卡:白 / 6% 黑,不受换算影响');
  once(composer, '.backgroundColor(this.tc(Th.c.fillTertiary))', '输入区「+」钮的底');
  const row = lf('components/SessionRowItem.ets');
  assert.ok(backgroundArgs(row).some((a) => a.includes("'#33ffffff'")), '按下态的 20% 白仍是 .backgroundColor');
  // 行自己的底是一整条三元式(选中 / 失焦选中 / 悬停 / 按下都在里面):能取到 selection, 所以整处改走 Th.solid
  once(row, '.linearGradient(Th.solid(this.active ? (this.winActive ? this.tc(Th.c.selection) : this.tc(Th.c.selectionUnfocused))', '会话行自己的底');
  assert.equal(backgroundArgs(row).some((a) => a.includes('Th.c.selection')), false, '会话行自己的底不再经 .backgroundColor');
  const toolbar = lf('components/Toolbar.ets');
  once(toolbar, '.backgroundColor(this.hover === o.key ? this.tc(Th.c.fillTertiary) : Color.Transparent)', '工具栏钮的悬停填充仍是 .backgroundColor');
  once(lf('pages/Sidebar.ets'), '.backgroundColor(this.tc(this.searchFocus ? Th.c.bgElevated : Th.c.fillSecondary))', '侧栏搜索框的底(白 / 6% 黑)仍是 .backgroundColor');
});

test('四处经方法 / 选项取色的调用点也都改走了 Th.solid,而且只包一层', () => {
  once(lf('components/Composer.ets'), '.linearGradient(Th.solid(this.sendBg()))', '发送钮');
  once(lf('components/stream/ErrorCardV7.ets'), '.linearGradient(Th.solid(this.chipColor(it)))', '失败卡的标签');
  once(lf('pages/Wizard.ets'), '.linearGradient(Th.solid(this.tc(this.stepColor(i))))', '向导的步骤点');
  once(lf('components/Toolbar.ets'), '.linearGradient(Th.solid(o.bg))', '工具栏的胶囊钮');
  for (const rel of walk(etsDir)) {
    const text = lf(rel);
    assert.equal(/\.backgroundColor\([^)]*Th\.solid\(/.test(text), false, `${rel}: Th.solid 被包在 .backgroundColor 里(照样会被换算)`);
    assert.equal(/Th\.solid\(Th\.solid\(/.test(text), false, `${rel}: Th.solid 套了两层`);
  }
});
