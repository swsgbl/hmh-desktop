// FIX-42 / LOC-3H 回归: 文件页文件行的字体对齐 Windows(等宽 code 字体)。
// 事实(监督者 2026-12-09 19:10 十倍放大图): 「app.js」的句点在(dumpLayout orig="app.js"), 但系统默认比例字体把点
//   贴在第二个 p 的碗底, 1 倍下肉眼读成「appjs」; 同屏 a.txt / b.txt / README.md 的点都清楚, 只有 p. 这个组合糊在一起。
// Windows 基准(apps/desktop/renderer/src/app.css L311, 只读):
//   .fs-row { text-align: left; padding: 5px 8px; border-radius: var(--hmh-radius-sm);
//             font: var(--hmh-font-size-xs)/18px var(--hmh-font-mono); color: var(--hmh-label-secondary); }
//   → 文件行是等宽的代码体。深开鸿 FilesPane 的 fsCell() 里 Text(e.name) 原为 fontSize(Metrics.fontCallout)
//   且没有 fontFamily(= 系统比例字体)。
// 修复: 该 Text 改 fontSize(Metrics.fontCode) + .fontFamily(FontStack.mono)。面包屑路径 / 「上级」钮 / 预览区不动。
// 结构用源码正则锁定; 界面核对(文件名里的点清楚可辨)由监督者在内核空闲时做。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ets = (p: string) => readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', ...p.split('/')), 'utf8').replace(/\r\n/g, '\n')
const pane = ets('components/FilesPane.ets')
const theme = ets('theme/Theme.ets')

/** 文件行 = ForEach(this.entries(), …) 里的 Row > LucideIcon + Text(e.name) … 直到 Row 的属性链(含 padding / alignItems) */
const rowBlock = pane.match(/ForEach\(this\.entries\(\), \(e: FsEntry\) => \{[\s\S]*?\n            \.width\('100%'\)\s*\n\s*\.height\(26\)\s*\n\s*\.padding\(\{ left: 12, right: 6 \}\)[\s\S]*?\n\s*\.alignItems\(VerticalAlign\.Center\)/)
const nameText = pane.match(/Text\(e\.name\)\n((?:\s+\.[a-zA-Z]+\([^\n]*\)\s*(?:\/\/[^\n]*)?\n)+)/)

test('LOC-3H ①: 文件行 Text(e.name) 挂着 fontFamily(FontStack.mono) 与 fontSize(Metrics.fontCode)', () => {
  assert.ok(rowBlock, 'file row block: ForEach(this.entries()) … .height(26)')
  assert.ok(nameText, 'Text(e.name) with attribute chain')
  const chain = nameText![1]
  assert.match(chain, /\.fontSize\(Metrics\.fontCode\)/, '字号 = Metrics.fontCode(原 Metrics.fontCallout)')
  assert.match(chain, /\.fontFamily\(FontStack\.mono\)/, '字体 = FontStack.mono(等宽 code 字体, Windows --hmh-font-mono)')
  assert.doesNotMatch(chain, /Metrics\.fontCallout/, '不再用 fontCallout(那是 callout 比例字号的尺寸)')
  // 只有一处 Text(e.name): 改的就是文件行
  assert.equal((pane.match(/Text\(e\.name\)/g) || []).length, 1, 'exactly one Text(e.name) in FilesPane')
  // 该 Text 位于文件行块内
  assert.ok(rowBlock![0].includes('Text(e.name)'), 'Text(e.name) is inside the file row')
});

test('LOC-3H ②: 两个 token 确实存在且 import 齐全(不是拼错的名字 / 不是未导入的符号)', () => {
  assert.match(theme, /static readonly fontCode: number = 12;/, 'Metrics.fontCode = 12')
  assert.match(theme, /static readonly codeLH: number = 18/, 'Metrics.codeLH = 18(Windows .fs-row 的 /18px, 备查)')
  assert.match(theme, /static mono: string = /, 'FontStack.mono defined')
  assert.match(pane, /import \{ FontStack, Th, Metrics \} from '\.\.\/theme\/Theme'/, 'FilesPane imports FontStack + Metrics')
});

test('LOC-3H ③: 只改文件行 —— 面包屑路径 / 「上级」钮 / 预览区 / 添加输入框的字体设置保持原样', () => {
  // 面包屑路径文本仍是 callout、比例字体(Windows .fs-crumbs 只设 font-size, 无 mono)
  const crumb = pane.match(/Text\(this\.fsPath === '' \? this\.L\('dock\.wsRoot'\) : this\.fsPath\)\n((?:\s+\.[a-zA-Z]+\([^\n]*\)\s*\n)+)/)
  assert.ok(crumb, 'breadcrumb path Text')
  assert.match(crumb![1], /\.fontSize\(Metrics\.fontCallout\)/, 'breadcrumb stays fontCallout')
  assert.doesNotMatch(crumb![1], /FontStack\.mono/, 'breadcrumb not switched to mono')
  // 「上级」钮
  const parent = pane.match(/Text\(this\.L\('dock\.parent'\)\)\n((?:\s+\.[a-zA-Z]+\([^\n]*\)\s*\n)+)/)
  assert.ok(parent, 'parent button Text')
  assert.match(parent![1], /\.fontSize\(Metrics\.fontCallout\)/)
  assert.doesNotMatch(parent![1], /FontStack\.mono/)
  // 预览区: 原本就是 fontFootnote + mono, 不受影响
  assert.match(pane, /Text\(this\.previewText\(\)\)\n\s*\.fontSize\(Metrics\.fontFootnote\)\n\s*\.fontFamily\(FontStack\.mono\)/, 'preview unchanged (fontFootnote + mono)')
  // 全文件 mono 恰好 3 处: 添加路径输入框(原有) + 文件行(本棒) + 预览(原有)
  assert.equal((pane.match(/\.fontFamily\(FontStack\.mono\)/g) || []).length, 3, 'exactly three FontStack.mono usages (add input, file row, preview)')
  assert.equal((pane.match(/Metrics\.fontCode/g) || []).length, 1, 'fontCode used only on the file row')
});

test('LOC-3H ④: 行高/行容器未变(一行级修改, 只动字号与字体)', () => {
  assert.match(rowBlock![0], /\.height\(26\)/, 'row height still 26')
  assert.match(rowBlock![0], /\.padding\(\{ left: 12, right: 6 \}\)/, 'row padding unchanged')
  assert.match(rowBlock![0], /LucideIcon\(\{ name: this\.isDir\(e\) \? 'folder' : 'file', side: 16/, 'icon 16 (LOC-F3h: Windows .fs-row 的图标是默认 16; 这里原先断言的是 14)')
  assert.match(nameText![1], /\.maxLines\(1\)/, 'single line')
  assert.match(nameText![1], /\.textOverflow\(\{ overflow: TextOverflow\.Ellipsis \}\)/, 'ellipsis kept');
});
