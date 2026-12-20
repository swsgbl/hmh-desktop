// LOC-F3p:输入框(TextInput)里输入的文字与占位文字在 KaihongOS 上被上下裁掉 —— 原因与修法(2026-12-18,取证机上三轮探针量出来的):
//   这个平台上 TextInput 的 .padding() 省略上下时, 系统的默认上下内边距很大(约各 6), 控件高度不到 32 时文字被上下裁掉(看着像一种很小的
//   怪字体, 数字都对不上);上下显式写 0 就完整清晰(与 Windows 的 .text-field padding: 0 8px 一个样子);TextArea 不受影响。
//   规矩:每一个高度不到 32 的 TextInput(含 height('100%') 的), .padding({...}) 里必须显式写出 top 与 bottom。
//   这份测试在真实源码上数出全部 TextInput, 逐个核这条规矩, 并把清单钉死(新添一个紧凑的输入框却没写上下 → 红;处数变了 → 红)。
//   改前(HEAD ccee72b):13 处 TextInput 里 10 处紧凑的都没写上下(重命名框与向导的两个框连 padding 都没写)。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
/** 去掉行尾注释(字符串里的 // 不算,地址一类的占位文字里有) */
const noComment = (l: string): string => {
  let quote: string | null = null;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (quote !== null) { if (ch === '\\') i++; else if (ch === quote) quote = null; }
    else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '/' && l[i + 1] === '/') return l.slice(0, i).trimEnd();
  }
  return l.trimEnd();
};
/** 属性行在去掉字符串与行尾注释之后的样子(两者里都有括号, 不去掉会把配平算乱) */
const bare = (l: string): string => noComment(l)
  .replace(/'(?:[^'\\]|\\.)*'/g, "''")
  .replace(/"(?:[^"\\]|\\.)*"/g, '""')
  .trimEnd();

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.ets')) out.push(p);
  }
  return out;
}

interface Site { file: string; line: number; chain: string; height: string; }

/** 属性链(同 locf3e-composer.test.ts):从 TextInput( 那一行起, 到缩进回退(不再是 .xxx( 开头的属性行)为止;多行的属性体按括号配平算一项。
 *  配平按去掉字符串的行算(字符串里有括号);链里留的是只去注释的行(高度可能写成 .height('100%'), 字符串要留着) */
function chainAt(lines: string[], i: number): string {
  let depth = 0;
  const out: string[] = [];
  for (let j = i; j < lines.length; j++) {
    const t = noComment(lines[j]);
    // 注释行与空行属于这条链(与 locf3e 的截法相同):不参与配平, 也不算「缩进回退」
    if (t.trim() !== '') {
      const b = bare(lines[j]);
      if (j > i && depth <= 0 && !/^\s*\./.test(b)) break;
      for (const ch of b) { if (ch === '(') depth++; else if (ch === ')') depth--; }
    }
    out.push(t);
  }
  return out.join('\n');
}

const theme = lf(join(etsDir, 'theme', 'Theme.ets'));
const metric = (name: string): number => {
  const m = new RegExp(`static readonly ${name}: number = ([0-9.]+)`).exec(theme);
  assert.ok(m, `Theme.ets 里找不到 Metrics.${name}`);
  return Number(m[1]);
};
/** 高度:字面量原样(百分数去掉引号);Metrics.xxx 换成 Theme 里的数;没写 .height = 系统默认的 40 */
function heightOf(chain: string, where: string): string {
  const m = /\.height\(([^)]*)\)/.exec(chain);
  if (!m) return 'default';
  const arg = m[1].trim();
  if (/^[0-9.]+$/.test(arg)) return arg;
  if (/^'[0-9]+%'$/.test(arg)) return arg.replace(/'/g, '');
  const k = /^Metrics\.([A-Za-z0-9_]+)$/.exec(arg);
  if (k) return String(metric(k[1]));
  throw new Error(`${where}: .height(${arg}) 这种写法没见过, 先看一眼再定`);
}
const isCompact = (height: string): boolean => height !== 'default' && (height.endsWith('%') || Number(height) < 32);
/** .padding({...}) 里 top 与 bottom 都写了数字(或整个就是 .padding(0)) */
const hasTopBottom = (chain: string): boolean => {
  if (/\.padding\(0\)/.test(chain)) return true;
  const m = /\.padding\((\{[^}]*\})\)/.exec(chain);
  return m !== null && /\btop:\s*[0-9.]+/.test(m[1]) && /\bbottom:\s*[0-9.]+/.test(m[1]);
};

function sites(): Site[] {
  const out: Site[] = [];
  for (const f of walk(etsDir)) {
    const lines = lf(f).split('\n');
    lines.forEach((l, i) => {
      if (!/^\s*TextInput\(/.test(bare(l))) return;
      const file = relative(etsDir, f).replace(/\\/g, '/');
      const chain = chainAt(lines, i);
      out.push({ file, line: i + 1, chain, height: heightOf(chain, `${file}:${i + 1}`) });
    });
  }
  return out;
}

/** 清单(文件按路径排序, 同一个文件里按行):10 处紧凑的与 3 处默认高度的 */
const COMPACT = [
  'components/CmdkPanels.ets 100%',
  'components/Composer.ets 26',
  'components/FilesPane.ets 28',
  'components/ProviderSetup.ets 28',
  'components/SessionRowItem.ets 22',
  'pages/SettingsPage.ets 28',
  'pages/SettingsPage.ets 28',
  'pages/Sidebar.ets 26',
  'pages/Wizard.ets 28',
  'pages/Wizard.ets 28',
];
const TALL = ['pages/FilesPage.ets', 'pages/SessionsPage.ets', 'pages/SessionsPage.ets'];

test('LOC-F3p 清单:13 处 TextInput, 其中 10 处高度不到 32(要写上下内边距), 3 处是默认高度', () => {
  const all = sites();
  assert.deepEqual(all.filter((s) => isCompact(s.height)).map((s) => `${s.file} ${s.height}`), COMPACT);
  assert.deepEqual(all.filter((s) => !isCompact(s.height)).map((s) => s.file), TALL);
  assert.equal(all.length, 13, 'TextInput 的处数');
});

test('LOC-F3p 每一个高度不到 32 的输入框都把上下内边距显式写出来(.padding({...}) 里有 top 与 bottom)', () => {
  for (const s of sites().filter((x) => isCompact(x.height))) {
    assert.ok(hasTopBottom(s.chain), `${s.file}:${s.line}(高 ${s.height})的 padding 没写上下`);
  }
});

test('LOC-F3p 检查器自己:省略上下的写法判不过, 写了就过', () => {
  assert.equal(hasTopBottom("TextInput({ text: 'a' }).height(28).padding({ left: 8, right: 8 })"), false);
  assert.equal(hasTopBottom("TextInput({ text: 'a' }).height(28).padding({ top: 0, bottom: 0, left: 8, right: 8 })"), true);
  assert.equal(hasTopBottom("TextInput({ text: 'a' }).height(28).padding({ left: 8, right: 8, top: 0 })"), false);
  assert.equal(hasTopBottom("TextInput({ text: 'a' }).height(28)"), false);
  assert.equal(hasTopBottom("TextInput({ text: 'a' }).height(28).padding(0)"), true);
  assert.equal(hasTopBottom("TextInput({ text: 'a' }).height(28).padding({ left: 8, top: 0, right: 8, bottom: 0 })"), true);
  assert.equal(isCompact('100%'), true);
  assert.equal(isCompact('28'), true);
  assert.equal(isCompact('40'), false);
  assert.equal(isCompact('default'), false);
  assert.equal(heightOf("TextInput({ text: 'a' }).padding({ top: 0, bottom: 0, left: 0, right: 0 }).height('100%')", '自检'), '100%');
  assert.equal(heightOf("TextInput({ text: 'a' }).height(Metrics.inputH)", '自检'), String(metric('inputH')));
  assert.equal(heightOf("TextInput({ text: 'a' }).layoutWeight(1)", '自检'), 'default');
});
