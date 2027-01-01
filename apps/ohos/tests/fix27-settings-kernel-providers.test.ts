/**
 * FIX-27 · 设置两处与 Windows 对齐(结构级单测, 读源码断言)
 *  ①内核页演示态分支: Windows SettingsPanel.tsx L143-166 —— 模式行(real ? modeReal : modeFake) + 三钮
 *    「选择入口…/恢复自动发现/重新配置(安装向导)」(L153-155)+ shareNote, 无地址 / 令牌表单
 *  ②Provider 页: Windows 的密钥框 type="password" 恒遮、无显隐钮(KEY1 起这个框在 components/ProviderSetup.tsx);
 *    深开鸿这边自 LOC-F3m(2026-12-17)起同样是 components/ProviderSetup.ets, 页面分支只剩挂组件 / 「添加」小钮 / 结果那一句(②a / ②a 补 两条按它逐项对齐)
 * 同构源:apps/ohos/entry/src/main/ets/pages/SettingsPage.ets、components/ProviderSetup.ets、model/I18n.ets
 * Windows 基准只读:G:/hmh-desktop-wtA7/apps/desktop/renderer/src/{components/SettingsPanel.tsx,components/ProviderSetup.tsx,i18n.ts}
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../entry/src/main/ets/pages/SettingsPage.ets', import.meta.url), 'utf8')
const i18n = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8')
const setup = readFileSync(new URL('../entry/src/main/ets/components/ProviderSetup.ets', import.meta.url), 'utf8')
const winPanel = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/renderer/src/components/SettingsPanel.tsx', 'utf8')
const winSetup = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/renderer/src/components/ProviderSetup.tsx', 'utf8')
const winI18n = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/renderer/src/i18n.ts', 'utf8')

/** 内核页分支:从 `if (this.tab === 'kernel')` 到 `if (this.tab === 'approval')` */
function kernelBlock(src: string): string {
  const a = src.indexOf("if (this.tab === 'kernel')")
  const b = src.indexOf("if (this.tab === 'approval')", a)
  assert.ok(a >= 0 && b > a, '内核页分支未找到')
  return src.slice(a, b)
}
/** Provider 页分支:从 `if (this.tab === 'providers')` 到 `if (this.tab === 'about')` */
function providersBlock(src: string): string {
  const a = src.indexOf("if (this.tab === 'providers')")
  const b = src.indexOf("if (this.tab === 'about')", a)
  assert.ok(a >= 0 && b > a, 'Provider 页分支未找到')
  return src.slice(a, b)
}

test('FIX-27 ①a Windows 基准未变: 内核页三钮顺序 pickEntry → resetAuto → rerunWizard, 密钥框 type="password"', () => {
  const seg = winPanel.slice(winPanel.indexOf("p.tab === 'kernel'"), winPanel.indexOf("p.tab === 'approval'"))
  const i1 = seg.indexOf('onClick={p.pickRuntime}>{S.pickEntry}')
  const i2 = seg.indexOf('onClick={p.resetRuntimeAuto}>{S.resetAuto}')
  const i3 = seg.indexOf('onClick={p.rerunWizard}>{S.rerunWizard}')
  assert.ok(i1 >= 0 && i2 > i1 && i3 > i2, 'Windows 内核页三钮顺序变了(FIX-27 基准漂移)')
  // KEY1(Windows @ 1d08821)起密钥框不在 SettingsPanel.tsx 里, 在 components/ProviderSetup.tsx(添加模型服务的表单):仍是 type="password", 而且是那里唯一的密码框
  assert.strictEqual(winSetup.match(/<input[^>]*type="password"/g)?.length, 1, 'Windows 密钥框不再是 password(应在 ProviderSetup.tsx 里恰好 1 处)')
  assert.ok(!/Show|Hide|显示|隐藏|eye/i.test(winPanel), 'Windows 设置面板(内核页与服务商页都在这个文件里)出现显隐控件? 如实登记')
})

test('FIX-27 ①b(FIX-32 改写) 深开鸿内核页: 无条件单结构 = 模式行(demoMode ? modeFake : modeReal) + 三钮同序, 地址 / 令牌表单只在 pickEntryOpen 时展开', () => {
  const k = kernelBlock(page)
  assert.ok(k.includes("this.demoMode ? this.L('set.modeFake') : this.L('set.modeReal')"), '模式行文案不随演示态切换')
  assert.ok(!k.includes('if (this.demoMode && !this.pickEntryOpen) {'), 'FIX-27 的演示 / 真实双分支仍在(FIX-32 要求无条件结构)')
  const r0 = k.indexOf("Row({ space: 8 }) {")   // 三钮所在的 .settings-actions Row
  const r1 = k.indexOf(".alignItems(VerticalAlign.Center)", r0)
  const three = k.slice(r0, r1)
  const i1 = three.indexOf("this.smBtn({ label: this.L('set.pickEntry')")
  const i2 = three.indexOf("this.smBtn({ label: this.L('set.resetAuto')")
  const i3 = three.indexOf("this.smBtn({ label: this.L('set.rerunWizard')")
  assert.ok(i1 >= 0 && i2 > i1 && i3 > i2 && r0 > 0 && r1 > r0, '三钮缺失或顺序错 / 不在同一个 Row')
  // 表单必须包在 if (this.pickEntryOpen) 里
  const fi = k.indexOf('if (this.pickEntryOpen) {')
  assert.ok(fi > 0, '地址 / 令牌表单没有包在 if (this.pickEntryOpen)')
  assert.ok(k.indexOf(".id('set-url')") > fi && k.indexOf(".id('set-token')") > fi, '地址 / 令牌框跑到展开条件之外(默认会渲染)')
  assert.ok(k.includes("this.L('set.shareNote')"), 'shareNote 缺失')
})

test('FIX-27 ①c(FIX-32 改写) 真实态表单(展开后): 地址 / 令牌 / 保存 在 pickEntryOpen 分支; 无「测试连接」钮、无「显示」钮', () => {
  const k = kernelBlock(page)
  const e = k.slice(k.indexOf('if (this.pickEntryOpen) {'))
  assert.ok(e.includes(".id('set-url')") && e.includes(".id('set-token')"), '地址 / 令牌框被带坏')
  assert.ok(e.includes('this.doSave()'), '保存钮被带坏')
  assert.ok(!k.includes('this.doTest()'), '「测试连接」钮应按 Windows 删除(FIX-32)')
  assert.ok(!k.includes("'Show' : '显示'") && !k.includes("'Hide' : '隐藏'"), '内核页仍有「显示 / 隐藏」文字钮')
})

test('FIX-27 ①d doResetRuntimeAuto = 只清入口地址(Windows setRuntime(\'\') 不动其他配置)→ 回演示, 发布 demoRev, 令牌原样', () => {
  const m = page.match(/private async doResetRuntimeAuto\(\): Promise<void> \{([\s\S]*?)\n  \}/)
  assert.ok(m, 'doResetRuntimeAuto 缺失')
  const body = m![1]
  assert.ok(body.includes("this.store.saveConfig('', this.store.token)"), '清地址时必须原样带回 store 当前令牌(不能清空 / 不能用表单未保存值)')
  assert.ok(!body.includes("saveConfig('', '')"), '不许把令牌一并清空(验证机真实内核的 token 会丢)')
  assert.ok(body.includes("this.baseUrl = ''") && body.includes("this.pickEntryOpen = false"), '表单残留')
  assert.ok(body.includes('this.store.enterDemo()'), '未回演示')
  assert.ok(body.includes("'demoRev'"), '未发布 demoRev(侧栏 / 检查器不会重拉假数据)')
})

test('FIX-27 ②a(LOC-F3m 改写) Provider 页: 密钥框恒遮, 无「显示」钮, 无 pvKeyMasked —— 表单整个在 components/ProviderSetup.ets 里, 页面分支里不再有自己的输入框与保存钮', () => {
  const p = providersBlock(page)
  assert.ok(!page.includes('pvKeyMasked'), 'pvKeyMasked 仍存在')
  assert.ok(p.includes('ProviderSetup({'), 'Provider 页没有挂配置组件')
  assert.ok(!p.includes('this.field('), 'Provider 页分支里还有页面自己的输入框(LOC-F3m 起输入框都在 ProviderSetup 组件里)')
  assert.ok(!page.includes('@Builder\n  field(') && !page.includes('interface FieldOpts'), '页面里还留着旧表单的 field / FieldOpts')
  // 组件里:密钥是唯一的密码框, 关掉 ArkUI 自带的眼睛图标(显隐控件一条见 locf3m-component)
  assert.strictEqual(setup.match(/mask: true/g)?.length, 1, 'ProviderSetup.ets 里 mask: true 应恰好 1 处(密钥框)')
  assert.ok(setup.includes("key: 'pv-key', mask: true"), '密钥框不是恒遮')
  assert.ok(setup.includes('.showPasswordIcon(false)'), '密钥框没关系统自带的眼睛图标')
  assert.ok(!p.includes("'Show' : '显示'") && !p.includes("'Hide' : '隐藏'"), 'Provider 页仍有显隐钮')
  // 保存:页面分支里不再有旧的「保存 Provider」钮;保存钮在组件里, 文字与动作由页面交进去
  assert.ok(!p.includes("this.smBtn({ label: this.L('set.saveProvider')"), 'Provider 页分支里还有旧的「保存 Provider」钮(与组件里的保存钮重复)')
  assert.ok(p.includes("saveLabel: this.T('setupSave')") && p.includes('onSave: (): void => { this.doSaveProvider() }'), '没把保存钮的文字 / 动作交给组件')
  assert.ok(setup.includes("if (this.saveLabel !== '')") && setup.includes(".id('pv-save')"), '组件里的保存钮只在给了文字时出现(Windows: save 未给 = 向导那种没有保存钮的用法)')
})

test('FIX-27 ②a 补(LOC-F3m, 2026-12-17 改写) 服务商页签 = Windows SettingsPanel.tsx L181-206: 正在添加 / 一个都没有 → 组「添加模型服务」+ 配置组件(带保存钮);否则带「+」的小钮;保存结果那一句在最后', () => {
  const seg = winPanel.slice(winPanel.indexOf("p.tab === 'providers'"), winPanel.indexOf("p.tab === 'about'"))
  assert.ok(seg.includes('<ProviderSetup L={p.L} locale={p.locale} state={p.providerSetup} dispatch={p.dispatchProviderSetup}'), 'Windows 服务商页签里 ProviderSetup 的用法变了')
  assert.ok(seg.includes('p.providerAdding || p.providers.length === 0 ? (') && seg.includes('data-testid="provider-add"'), 'Windows「添加模型服务」(按钮;正在添加时直接出表单)变了')
  assert.ok(winSetup.includes('<div className="setup-chips" role="radiogroup"') && winSetup.includes('data-testid="provider-key-page"') && winSetup.includes('data-testid="provider-setup-status"'), 'Windows ProviderSetup 的服务商选项 / 取密钥链接 / 状态行变了')
  // 深开鸿:同一个条件, 两个分支, 顺序同 Windows
  const p = providersBlock(page)
  const c = p.indexOf('if (this.providerAdding || this.providers.length === 0) {')
  assert.ok(c > 0, '「正在添加或一个都没有」的条件缺失(应与 Windows 同一个条件)')
  const e = p.indexOf('} else {', c)
  assert.ok(e > c, '条件没有 else 分支')
  const adding = p.slice(c, e)
  const idle = p.slice(e)
  assert.ok(adding.includes("this.groupTitle({ title: this.T('setupAdd') })"), '正在添加分支缺组标题「添加模型服务」')
  assert.ok(adding.includes('ProviderSetup({') && adding.includes("saveLabel: this.T('setupSave')") && adding.includes('onSave: (): void => { this.doSaveProvider() }'), '正在添加分支里没有带保存钮的配置组件')
  assert.ok(!adding.includes(".id('pv-add')"), '正在添加分支里不该再出「添加」小钮')
  assert.ok(idle.includes(".id('pv-add')") && idle.includes("this.T('setupAdd')") && idle.includes("LucideIcon({ name: 'plus'"), '未在添加分支缺「+ 添加模型服务」小钮')
  assert.ok(!idle.includes('ProviderSetup({'), '未在添加时表单不该直接渲染')
  // Windows App.tsx setProviderAdding(on): 打开 = 清掉上一次的那一句
  assert.ok(idle.includes('this.providerAdding = true') && idle.includes("this.pvMsg = ''"), '点「添加」没有清掉上一次保存的那一句')
  // 保存结果那一句在最后(role=status, 无图标 → note, 不是 warn)
  const n = p.indexOf("if (this.pvMsg !== '') {")
  assert.ok(n > e && p.slice(n).includes('this.note({ text: this.pvMsg, warn: false })'), '保存结果那一句不在最后 / 带了警示样式')
  assert.ok(!p.includes('this.warnBox(') && !p.includes('this.pvMsgOk'), '保存结果仍走旧的警示框 / pvMsgOk')
})

test('FIX-27 ②c(LOC-F3m) doSaveProvider = Windows App.tsx L506-524 saveProvider: 表单没填全 → 「请填写…」;失败 → 原因一句;成功 → 保存好的那一句 + 清表单 + 收起「正在添加」+ 重拉列表', () => {
  const m = page.match(/private async doSaveProvider\(\): Promise<void> \{([\s\S]*?)\n  \}/)
  assert.ok(m, 'doSaveProvider 缺失')
  const b = m![1]
  assert.ok(b.includes('const input = providerInputOf(setupState())'), '没从配置组件的状态取表单(Windows: input === null → 必填提示)')
  assert.ok(b.includes("this.pvMsg = this.L('set.required')"), '表单没填全没有「请填写…」提示')
  assert.ok(b.includes('saveProviderThenSelect('), '保存调用缺失')
  assert.ok(b.includes("this.pvMsg = this.L('set.saveFailed').replace('{e}', res.error)"), '失败时没有带原因的那一句')
  assert.ok(b.includes('this.pvMsg = providerSavedHint(res, S)'), '成功时没有「保存好的」那一句')
  assert.ok(b.includes('dispatchSetup(evReset())'), '成功后没有清表单(Windows dispatch({type:\'reset\'}))')
  assert.ok(b.includes('this.providerAdding = false'), '成功后没有收起「正在添加」(Windows setProviderAdding(false))')
  assert.ok(b.includes('this.loadState()'), '成功后没有重拉服务商列表(Windows refreshProviders)')
})

test('FIX-27 ②b I18n set.pickEntry / set.resetAuto 中英文案与 Windows 逐字一致', () => {
  const must: Array<[string, string, string]> = [
    ['set.pickEntry', '选择入口…', 'Browse…'],
    ['set.resetAuto', '恢复自动发现', 'Reset to auto-detect'],
    ['set.modeFake', '演示(假数据)', 'Demo (fake data)'],
    ['set.rerunWizard', '重新配置(安装向导)', 'Re-run setup wizard'],
  ]
  for (const [k, z, e] of must) {
    assert.ok(i18n.includes(`'${k}': '${z}'`), `I18n zh 缺/不符 ${k}`)
    assert.ok(i18n.includes(`'${k}': '${e}'`), `I18n en 缺/不符 ${k}`)
    assert.ok(winI18n.includes(`${k.replace('set.', '')}: '${z}'`) || winI18n.includes(`: '${z}'`), `Windows zh 原文变了? ${z}`)
    assert.ok(winI18n.includes(`: '${e}'`), `Windows en 原文变了? ${e}`)
  }
})
