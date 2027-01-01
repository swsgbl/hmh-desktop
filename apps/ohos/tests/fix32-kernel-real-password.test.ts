/**
 * FIX-32 · 内核页真实模式与密码框图标对齐 Windows(结构级单测, 读源码断言)
 *  基准 Windows SettingsPanel.tsx L143-166: 内核页不分演示 / 真实 —— 模式行(real ? modeReal : modeFake)/
 *  入口行(仅 runtimeEntry != null)/ 三钮「选择入口…/恢复自动发现/重新配置(安装向导)」/ 失效提示 / shareNote;
 *  **没有地址 / 令牌输入框, 没有「保存」「测试连接」**。密码输入(添加模型服务的 API Key 框 —— KEY1 起在 components/ProviderSetup.tsx, 向导里用的是同一个组件)= type="password", 无显隐控件。
 *  深开鸿等价: 地址 / 令牌表单默认收起, 点「选择入口…」(Windows 弹文件选择器)才展开; 展开态只留「保存」作提交动作。
 *  深开鸿的添加模型服务表单自 LOC-F3m(2026-12-17)起 = components/ProviderSetup.ets(设置页与向导用同一个组件, 同 Windows), ⑤ / 补充 ② 指向它。
 * 同构源:apps/ohos/entry/src/main/ets/pages/SettingsPage.ets、components/ProviderSetup.ets、model/I18n.ets
 * Windows 基准只读:G:/hmh-desktop-wtA7/apps/desktop/renderer/src/{components/SettingsPanel.tsx,components/ProviderSetup.tsx,i18n.ts}
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../entry/src/main/ets/pages/SettingsPage.ets', import.meta.url), 'utf8')
const i18n = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8')
const setup = readFileSync(new URL('../entry/src/main/ets/components/ProviderSetup.ets', import.meta.url), 'utf8')   // LOC-F3m: 添加模型服务的表单在这里
const winPanel = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/renderer/src/components/SettingsPanel.tsx', 'utf8')
const winSetup = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/renderer/src/components/ProviderSetup.tsx', 'utf8')
const winI18n = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/renderer/src/i18n.ts', 'utf8')

function kernelBlock(src: string): string {
  const a = src.indexOf("if (this.tab === 'kernel')")
  const b = src.indexOf("if (this.tab === 'approval')", a)
  assert.ok(a >= 0 && b > a, '内核页分支未找到')
  return src.slice(a, b)
}
function providersBlock(src: string): string {
  const a = src.indexOf("if (this.tab === 'providers')")
  const b = src.indexOf("if (this.tab === 'about')", a)
  assert.ok(a >= 0 && b > a, 'Provider 页分支未找到')
  return src.slice(a, b)
}
/** 三钮标签在源码里的出现顺序(pickEntry → resetAuto → rerunWizard), 且三者必须同在一个 Row */
function assertThreeButtonsInOneRow(seg: string, msg: string): void {
  const r0 = seg.indexOf('Row({ space: 8 }) {')
  const r1 = seg.indexOf('.alignItems(VerticalAlign.Center)', r0)
  const three = seg.slice(r0, r1)
  const i1 = three.indexOf("this.smBtn({ label: this.L('set.pickEntry')")
  const i2 = three.indexOf("this.smBtn({ label: this.L('set.resetAuto')")
  const i3 = three.indexOf("this.smBtn({ label: this.L('set.rerunWizard')")
  assert.ok(r0 >= 0 && r1 > r0 && i1 >= 0 && i2 > i1 && i3 > i2, msg)
  assert.strictEqual(three.match(/this\.smBtn\(/g)?.length, 3, msg + ': 钮数应为 3(多出 Windows 没有的钮)')
}

test('FIX-32 ① Windows 基准未变: 内核页无条件结构, 无地址 / 令牌输入, 无「保存」「测试连接」', () => {
  const seg = winPanel.slice(winPanel.indexOf("p.tab === 'kernel'"), winPanel.indexOf("p.tab === 'approval'"))
  assert.ok(seg.includes('{real ? S.modeReal : S.modeFake}'), 'Windows 模式行变了')
  assert.ok(seg.includes('p.state?.runtimeEntry != null &&'), 'Windows 入口行条件变了')
  assert.ok(!/<input|<Field|TextField/.test(seg), 'Windows 内核页出现输入框? 如实登记')
  assert.ok(!/S\.save\b|testConn|Test connection/i.test(seg), 'Windows 内核页出现保存 / 测试连接? 如实登记')
  // 密码框: KEY1(Windows @ 1d08821)起在 components/ProviderSetup.tsx(provider-api-key)= type="password", 是那里唯一的密码框, 没有哪个输入框的 type 写成会变的;设置面板整个文件无显隐控件
  assert.strictEqual(winSetup.match(/<input[^>]*type="password"/g)?.length, 1, 'Windows 密码框不再是 password(应在 ProviderSetup.tsx 里恰好 1 处)')
  assert.ok(!/type=\{/.test(winSetup), 'Windows 添加模型服务里有输入框的 type 写成了会变的(显隐)? 如实登记')
  assert.ok(!/Show|Hide|显示|隐藏|eye/i.test(winPanel), 'Windows 设置出现显隐控件? 如实登记')
})

test('FIX-32 ② 内核页演示 / 真实同一结构: 三钮文案与顺序一致(不受 demoMode / pickEntryOpen 分支)', () => {
  const k = kernelBlock(page)
  assert.ok(!k.includes('if (this.demoMode'), '内核页仍按 demoMode 分叉(FIX-32 要求无条件结构)')
  assert.ok(k.includes("this.demoMode ? this.L('set.modeFake') : this.L('set.modeReal')"), '模式行只差文字')
  assertThreeButtonsInOneRow(k, '三钮缺失 / 顺序错 / 不在同一 Row')
  // 三钮的 Row 不在 if (this.pickEntryOpen) / if (this.store.baseUrl) 分支里
  const formAt = k.indexOf('if (this.pickEntryOpen) {')
  const rowAt = k.indexOf('Row({ space: 8 }) {')
  const entryAt = k.indexOf("if (!this.demoMode && this.store.baseUrl !== '') {")
  assert.ok(entryAt > 0 && rowAt > entryAt && formAt > rowAt, '顺序应为 入口行 → 三钮 Row → 展开表单')
  // 入口行结束(entryAt 之后的第一个 .alignItems) 必须在 Row 之前 → 三钮不在入口行分支里
  const entryEnd = k.indexOf('.alignItems(VerticalAlign.Center)', entryAt)
  assert.ok(entryEnd < rowAt, '三钮 Row 被包进了入口行的条件分支')
})

test('FIX-32 ③ 真实态默认不渲染地址 / 令牌输入: TextInput 只在 if (this.pickEntryOpen) 内', () => {
  const k = kernelBlock(page)
  const formAt = k.indexOf('if (this.pickEntryOpen) {')
  assert.ok(formAt > 0, '缺 pickEntryOpen 展开条件')
  const before = k.slice(0, formAt)
  assert.ok(!before.includes('TextInput('), '收起态仍渲染 TextInput')
  assert.ok(!before.includes("'set-url'") && !before.includes("'set-token'"), '收起态仍有地址 / 令牌框')
  const form = k.slice(formAt)
  assert.ok(form.includes(".id('set-url')") && form.includes(".id('set-token')"), '展开态缺地址 / 令牌框')
  // 展开态只有「保存」一个钮, 不多出 Windows 没有的钮(测试连接 / 重新配置 已在展开态之外)
  const formBody = form.slice(0, form.indexOf('} else if (this.testResult'))
  assert.ok(formBody.includes('this.doSave()'), '展开态缺保存(提交动作)')
  assert.ok(!formBody.includes('this.doTest()'), '展开态仍有「测试连接」(Windows 无)')
  assert.ok(!formBody.includes('this.doRerunWizard()'), '展开态重复「重新配置」(已在三钮里)')
  assert.strictEqual(formBody.match(/Button\(/g)?.length ?? 0, 1, '展开态钮数应为 1(保存)')
})

test('FIX-32 ④ 入口行: 按 Windows runtimeEntry 条件出现, 值 = 当前连接地址(不含令牌)', () => {
  const k = kernelBlock(page)
  // 演示态(demoActive 内存开关)可同时保留 baseUrl → 必须与模式行互斥: !demoMode && baseUrl 非空
  const at = k.indexOf("if (!this.demoMode && this.store.baseUrl !== '') {")
  assert.ok(at > 0, '缺入口行条件(应为 !demoMode && baseUrl 非空; 演示态不显入口行)')
  assert.ok(!k.includes("if (this.store.baseUrl !== '') {"), '入口行条件没排除演示态(FIX-32 演示态实测多出入口行)')
  const row = k.slice(at, k.indexOf('.alignItems(VerticalAlign.Center)', at))
  assert.ok(row.includes("this.L('set.entry')"), '入口行缺 set.entry 标签')
  assert.ok(row.includes('Text(this.store.baseUrl)'), '入口行的值应为 store.baseUrl')
  assert.ok(!row.includes('this.token') && !row.includes('this.store.token'), '入口行不许回显令牌')
})

test('FIX-32 ⑤(LOC-F3m 改写) 两处密码框(密钥框 = components/ProviderSetup.ets 的 field @Builder;令牌框 = 内核页)都关掉 ArkUI 自带眼睛图标; 内核页无「显示」钮; 令牌框恒 Password', () => {
  // Provider API Key: LOC-F3m 起在 components/ProviderSetup.ets(field @Builder, mask → Password, showPasswordIcon(false));页面里不再有自己的密钥框
  const fAt = setup.indexOf('  field(o: SetupFieldOpts) {')
  const fEnd = setup.indexOf('  fieldRow(o: SetupFieldOpts) {', fAt)
  assert.ok(fAt > 0 && fEnd > fAt, 'ProviderSetup.ets 的 field @Builder 未找到')
  const field = setup.slice(fAt, fEnd)
  assert.ok(field.includes('.showPasswordIcon(false)'), 'Provider 密钥框未关眼睛图标')
  assert.ok(field.includes('.type(o.mask ? InputType.Password : InputType.Normal)'), '密钥框应按 mask 走 Password')
  assert.strictEqual(setup.match(/mask: true/g)?.length, 1, 'mask: true 应恰好 1 处(密钥框)')
  assert.ok(setup.includes("key: 'pv-key', mask: true"), 'pv-key 不是 mask:true')
  assert.ok(!providersBlock(page).includes("key: 'pv-key'") && !providersBlock(page).includes('InputType.Password'), '设置页的服务商页签里还留着密钥框(应在组件里)')
  // 内核页令牌框
  const k = kernelBlock(page)
  const tAt = k.indexOf(".id('set-token')")
  assert.ok(tAt > 0, '内核页令牌框缺失')
  const tBox = k.slice(k.lastIndexOf('TextInput(', tAt), tAt)
  assert.ok(tBox.includes('.type(InputType.Password)'), '令牌框不是恒 Password')
  assert.ok(tBox.includes('.showPasswordIcon(false)'), '令牌框未关眼睛图标')
  assert.ok(!k.includes("'Show' : '显示'") && !k.includes("'Hide' : '隐藏'"), '内核页仍有「显示 / 隐藏」文字钮')
  assert.ok(!page.includes('tokenMasked'), 'tokenMasked 状态残留')
})

test('FIX-32 ⑥ 行为: doPickEntry 展开 / 收起并把 store 当前值带进表单; doSave 成功收起 → 入口行出现', () => {
  const m = page.match(/private doPickEntry\(\): void \{([\s\S]*?)\n  \}/)
  assert.ok(m, 'doPickEntry 缺失')
  const body = m![1]
  assert.ok(body.includes('if (this.pickEntryOpen) {') && body.includes('this.pickEntryOpen = false'), '再次点击应收起')
  assert.ok(body.includes('this.pickEntryOpen = true'), '首次点击应展开')
  assert.ok(body.includes('this.pickEntryOpen = false') && body.includes('this.baseUrl = this.store.baseUrl'), '收起时把表单丢弃的编辑还原成 store 当前值')
  assert.ok(body.includes("this.baseUrl = this.demoMode ? '' : this.store.baseUrl"), '演示态展开地址应为空(不回显 prefs 保留的真实地址), 真实态带当前值')
  assert.ok(body.includes("this.token = this.store.token") && !/this\.token = real|this\.token = ''/.test(body), '令牌任何模式下都带 store 当前值(保存时原样写回, 不清验证机 token)')
  const s = page.match(/private async doSave\(\): Promise<void> \{([\s\S]*?)\n  \}/)
  assert.ok(s, 'doSave 缺失')
  assert.ok(s![1].includes('this.pickEntryOpen = false'), '保存后应收起表单')
  assert.ok(s![1].includes('this.reconnectNow()'), '保存后应重连')
  // 「选择入口…」钮接的是 doPickEntry
  assert.ok(kernelBlock(page).includes("this.smBtn({ label: this.L('set.pickEntry'), primary: false, enabled: true, tap: (): void => { this.doPickEntry() } }"), '选择入口钮未接 doPickEntry')
})

test('FIX-32 ⑦ I18n set.entry 中英文案与 Windows 逐字一致', () => {
  assert.ok(i18n.includes("'set.entry': '入口'"), 'I18n zh 缺/不符 set.entry')
  assert.ok(i18n.includes("'set.entry': 'Entry'"), 'I18n en 缺/不符 set.entry')
  assert.ok(winI18n.includes("entry: '入口'") && winI18n.includes("entry: 'Entry'"), 'Windows entry 原文变了?')
})

test('FIX-32 补充 ① 关闭钮在页头右端、平时透明、有结构 id(Windows .sheet-head space-between + .icon-btn)', () => {
  const head = page.match(/Row\(\{ space: 8 \}\) \{[\s\S]*?\.id\('p-settings-tabs'\)/)
  assert.ok(head, '页头缺失')
  const h = head![0]
  assert.ok(h.includes('.justifyContent(FlexAlign.SpaceBetween)'), '页头应两端对齐(钮贴右端, Windows .sheet-head)')
  assert.ok(h.includes(".id('settings-close')"), '关闭钮应有结构导出 id')
  const close = h.match(/Row\(\) \{\s*Row\(\) \{ LucideIcon\(\{ name: 'x'[\s\S]*?settingsOpen', false\) \}\)/)
  assert.ok(close, '关闭钮缺失')
  const c = close![0]
  assert.ok(c.includes('.width(Metrics.iconBtnHit)') && c.includes('.height(Metrics.iconBtnHit)'), '命中区应 36×36(Windows .icon-btn)')
  assert.ok(c.includes('this.closeHover ? this.tc(Th.c.fillTertiary) : Color.Transparent'), '平时应透明, 悬停才给 fillTertiary(Windows .icon-btn:hover::before)')
  assert.ok(!/backgroundColor\(this\.tc\(Th\.c\.fillTertiary\)\)\s*\n\s*\.onClick/.test(c), '关闭钮不应常显灰底')
})

test('FIX-32 补充 ②(LOC-F3m 改写) Provider 表单的输入框(components/ProviderSetup.ets 的 field @Builder)= Windows .text-field(白底 + 描边 + 圆角 6; 聚焦强调色描边 + 3px accentFill 光环), 标签常规字重、宽 64', () => {
  const f = setup.match(/@Builder\s+field\(o: SetupFieldOpts\) \{([\s\S]*?)\n  \}/)
  assert.ok(f, 'field @Builder 缺失(LOC-F3m 起在 components/ProviderSetup.ets)')
  const b = f![1]
  const r = setup.match(/@Builder\s+fieldRow\(o: SetupFieldOpts\) \{([\s\S]*?)\n  \}/)
  assert.ok(r, 'fieldRow @Builder 缺失')
  const row = r![1]
  // .setup-row > .settings-k(panels.css L117):宽 64、色 label, 字重不变(常规)
  assert.ok(/Text\(o\.label\)[\s\S]*?\.width\(64\)/.test(row), '标签宽应为 64(.setup-row > .settings-k)')
  assert.ok(row.includes('.fontColor(this.tc(Th.c.label))'), '标签色应为 label(.settings-k)')
  assert.ok(!/\.fontWeight\(FontWeight\.(Bold|Medium|Bolder|Lighter|Black)\)/.test(row), '标签应常规字重(.settings-k 不改字重)')
  assert.ok(row.includes('Row({ space: 16 })'), '标签与输入框间距应为 16(.setup-row gap = space-lg)')
  assert.ok(b.includes('.backgroundColor(this.tc(Th.c.bgElevated))'), '输入框应白底 bgElevated(.text-field)')
  assert.ok(!b.includes('.backgroundColor(this.tc(Th.c.fillSecondary))'), '输入框不应再是灰底 fillSecondary')
  // 未聚焦描边 = Windows --hmh-border(12% 黑, tokens.css L56; 浅色实测 224,224,224);聚焦 = 强调色(.text-field:focus)
  assert.ok(b.includes("this.focused === o.key ? Th.c.accent : Th.c.stroke"), '聚焦应强调色描边, 未聚焦应是 12% 黑的 stroke')
  assert.ok(!b.includes('Th.c.border'), '未聚焦描边不该用 8% 的 border(Windows --hmh-border 是 12%)')
  assert.ok(b.includes('radius: RING_BUTTON, color: this.tc(Th.c.accentFill)'), '聚焦应有 3px accentFill 光环(.text-field:focus box-shadow)')
  assert.ok(b.includes('.borderRadius(Metrics.radiusSm)'), '圆角 6')
  assert.ok(b.includes('.height(Metrics.inputH)'), '高应为 inputH 28(.text-field height)')
  assert.ok(b.includes('.padding({ top: 0, bottom: 0, left: 8, right: 8 })'), '内边距应 0 8(.text-field);上下要显式写(LOC-F3p)')
  assert.ok(b.includes('.onFocus(') && b.includes('.onBlur('), '聚焦 / 失焦应切换 focused')
  assert.ok(b.includes('.showPasswordIcon(false)'), '密码框不得露出 ArkUI 自带眼睛图标')
})

test('FIX-32 补充 ③ 内核页「模式」取值 = .settings-value(常规字重 + 次要色)', () => {
  const m = page.match(/Text\(this\.demoMode \? this\.L\('set\.modeFake'\) : this\.L\('set\.modeReal'\)\)([\s\S]*?)\n\s*\}/)
  assert.ok(m, '模式取值缺失')
  const v = m![1]
  assert.ok(v.includes('.fontWeight(FontWeight.Normal)'), '模式取值应常规字重')
  assert.ok(v.includes('.fontColor(this.tc(Th.c.label2))'), '模式取值应次要色 label2')
})

test('FIX-32 补充 ④ 关于页许可行: 实心小三角折叠标记(浏览器 <summary> 默认), 标题常规文字色', () => {
  const mk = page.match(/@Builder\s+licMarker\(open: boolean\) \{([\s\S]*?)\n  \}/)
  assert.ok(mk, 'licMarker @Builder 缺失')
  // FIX-35: 字符 ▸ 在 HarmonyOS Sans 里字形仅 6x5(像素实测, 字号不是瓶颈) → 改 Polygon 实心三角 ≈8x9(与 Windows Chrome <summary> 标记同大), 展开转 90°
  assert.ok(/Polygon\(\{ width: (16|8), height: 16 \}\)/.test(mk![1]) && mk![1].includes('.points(') && mk![1].includes('.rotate({ angle: open ? 90 : 0'), 'licMarker 应用 Polygon 实心三角(字符 ▸ 字形仅 6x5, FIX-35 改), 展开转 90°')
  assert.ok(mk![1].includes('.fill(this.tc(Th.c.label))'), '三角应为实心 + 常规文字色')
  assert.ok(mk![1].includes(".accessibilityLevel('no')"), '三角不进 a11y 树(Windows <summary> ::marker 不进)')
  assert.ok((page.match(/this\.licMarker\(this\.licOpen === '(inter|lucide)'\)/g) || []).length === 2, '两行许可都应用 licMarker')
  assert.ok(!/LucideIcon\(\{ name: this\.licOpen === '(inter|lucide)' \? 'chevron-(down|right)'/g.test(page), '旧 chevron 箭头应删净')
  assert.ok(page.includes("Text(this.L('set.licenseInter')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label))"), '许可标题应常规文字色 label')
})
