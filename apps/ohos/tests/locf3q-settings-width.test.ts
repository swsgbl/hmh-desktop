// LOC-F3q: 设置面板随窗口变窄 —— 面板宽 = min(600, 窗口宽 − 32)(基准 = Windows NARROW1, ui/apple-design 7923180, 2026-12-18 已验收:
//   面板宽 = min(600, 窗口宽 − 32), 两侧各 16, 断点 632;页头两端对齐, 页签条占满关闭钮左边的剩余宽度)。
//   改前(HEAD e028157 + LOC-F3s):Index.ets 把设置面板写死 600 宽、居中, SettingsPage 的页签条写死 510 宽。取证机实测(2026-12-18 19:39,
//   窗口 565 宽):面板左右各被窗口边裁掉约 20px, 页签条第一个图标只剩半截, 右侧的开关贴着窗口右缘。
//   Index.ets 是 struct, 宿主机跑不了;这份测试把 settingsW() 原文取出来、转译后在假对象上真跑(做法同 tests/locf3s-toast-kinds.test.ts),
//   并钉住面板宽度 / 横位置 / 页签条的写法。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const index = lf(join(etsDir, 'pages', 'Index.ets'));
const page = lf(join(etsDir, 'pages', 'SettingsPage.ets'));

/** 跳过一个字符串(从引号起到配对的引号止;反斜杠转义的不算) */
function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
/** 取出 struct 里的一个方法(从行首的 `  private name(` 到配平的 `}`);字符串与注释里的花括号不算 */
function method(src: string, name: string, file: string): string {
  const head = `\n  private ${name}(`;
  const at = src.indexOf(head);
  assert.ok(at >= 0, `${file} 缺方法 ${name}`);
  assert.equal(src.indexOf(head, at + 1), -1, `${file} 里 ${name} 不止一个`);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    const ch = src[i];
    const nx = src[i + 1];
    if (ch === '/' && nx === '/') { i = src.indexOf('\n', i); continue; }
    if (ch === '/' && nx === '*') { i = src.indexOf('*/', i) + 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { i = skipString(src, i, ch); continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(at + 1, i + 1); }
  }
  throw new Error(`${file} 的 ${name} 没有配平`);
}
const hits = (src: string, re: RegExp): number => [...src.matchAll(new RegExp(re.source, 'g'))].length;

type Host = { winW: number; settingsW: () => number };
const js = ts.transpileModule(`class T {\n${method(index, 'settingsW', 'Index.ets')}\n}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
const panelAt = (winW: number): { w: number; x: number } => {
  const T = new Function(`${js}\nreturn T;`)() as new () => Host;
  const self = new T();
  self.winW = winW;
  const w = self.settingsW();
  return { w, x: (winW - w) / 2 };
};

test('LOC-F3q 窗口宽 ≥ 632: 面板宽 600、居中 —— 与从前逐项相同', () => {
  for (const winW of [1440, 1160, 900, 700, 632]) {
    const p = panelAt(winW);
    assert.equal(p.w, 600, `窗口宽 ${winW}`);
    assert.equal(p.x, (winW - 600) / 2, `窗口宽 ${winW} 的横位置`);
  }
});

test('LOC-F3q 窗口宽 < 632: 面板宽 = 窗口宽 − 32, 两侧各留 16(断点与留边同 Windows NARROW1)', () => {
  for (const winW of [631, 600, 560, 480, 360]) {
    const p = panelAt(winW);
    assert.equal(p.w, winW - 32, `窗口宽 ${winW}`);
    assert.equal(p.x, 16, `窗口宽 ${winW} 的左留边`);
    assert.equal(winW - p.x - p.w, 16, `窗口宽 ${winW} 的右留边`);
  }
});

test('LOC-F3q Index.ets: 设置面板的宽度与横位置都走 settingsW(), 不再有写死的 600', () => {
  assert.equal(hits(index, /\.width\(this\.settingsW\(\)\)\n\s+\.height\(this\.sheetH\(\)\)/), 1, '面板宽度');
  assert.equal(hits(index, /\.position\(\{ x: \(this\.winW - this\.settingsW\(\)\) \/ 2, y: this\.sheetY\(\) \}\)/), 1, '面板横位置');
  assert.equal(index.includes('.width(600)'), false, '还有写死 600 的宽度');
  assert.equal(index.includes('(this.winW - 600)'), false, '还有按 600 算的横位置');
});

test('LOC-F3q SettingsPage.ets: 页签条占满关闭钮左边的剩余宽度, 不再写死 510', () => {
  assert.equal(hits(page, /\.layoutWeight\(1\)[^\n]*\n\s+\.height\(36\)\n\s+\.alignItems\(VerticalAlign\.Center\)/), 1, '页签条');
  assert.equal(page.includes('.width(510)'), false, '还有写死 510 的宽度');
  assert.equal(hits(page, /\.id\('tip-set-' \+ idx\)/), 1, '六个页签还在页签条里');
});

test('LOC-F3q SettingsPage.ets: 页头仍是两端对齐(高 52), 关闭钮的命中区尺寸不变', () => {
  assert.equal(hits(page, /\.height\(52\)\n\s+\.justifyContent\(FlexAlign\.SpaceBetween\)/), 1, '页头两端对齐');
  assert.equal(hits(page, /\.width\(Metrics\.iconBtnHit\)\n\s+\.height\(Metrics\.iconBtnHit\)\n\s+\.borderRadius\(Metrics\.radiusMd\)\n\s+\.id\('settings-close'\)/), 1, '关闭钮');
});

// ---- POL1b(深开鸿镜像, 2027-01-01): 设置面板高度随内容(Windows .settings-panel height auto + max-height calc(100vh - 64px)) ----
//   取证机实测(VMware 那台, 应用内容区 1160×696): 「通用」页面板 254、「模型服务」页长到封顶 632, 切换时收缩 / 长高都对。
type SheetHost = { winH: number; sheetInnerH: number; sheetH: () => number };
const sheetJs = ts.transpileModule(`class T {\n${method(index, 'sheetH', 'Index.ets')}\n}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
const SheetT = new Function('Metrics', `${sheetJs}\nreturn T;`)({ toolbarH: 52 }) as new () => SheetHost;
const sheetAt = (winH: number, inner: number): number => {
  const self = new SheetT();
  self.winH = winH;
  self.sheetInnerH = inner;
  return self.sheetH();
};

test('POL1b Index.ets: 设置面板高度 = 页头 + 内容实高, 封顶窗口高 − 64; 没量到内容时用封顶值', () => {
  assert.ok(index.includes("@StorageProp('settingsInnerH') sheetInnerH: number = 0"), '内容实高经 AppStorage 进来');
  assert.equal(sheetAt(644, 0), 632, '没量到 → 封顶(696 − 64)');
  assert.equal(sheetAt(644, 202), 202, '内容矮 → 面板就那么高');
  assert.equal(sheetAt(644, 5000), 632, '内容高 → 封顶, 滚动区里滚');
  assert.equal(sheetAt(748, 0), 736, '800 高的窗口: 封顶 736(旧公式是 720)');
});

test('POL1b SettingsPage.ets: 滚动区内容量到高度就报「页头 52 + 内容」', () => {
  assert.ok(page.includes('const SHEET_HEAD_H: number = 52'), '页头实高常量(与上面钉住的页头 .height(52) 同值)');
  const at = page.indexOf(".id('p-settings-' + this.tab)");
  assert.ok(at >= 0, '内容列还在');
  const tail = page.slice(at, at + 700);
  assert.ok(tail.includes('.onAreaChange((_o: Area, n: Area): void => {'), '内容列挂了 onAreaChange');
  assert.ok(tail.includes("AppStorage.setOrCreate('settingsInnerH', SHEET_HEAD_H + Math.round(h))"), '报的是页头 + 内容');
  assert.ok(tail.includes('Number.isFinite(h) && h > 0'), 'NaN 守卫');
});
