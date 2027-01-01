/**
 * LOC-F3m 接线(读源码做断言; 写法同 tests/locf2-wiring.test.ts):配置模型服务的组件(components/ProviderSetup.ets)接进三个地方 ——
 *   设置页(pages/SettingsPage.ets)、首启向导(pages/Wizard.ets)、根层(pages/Index.ets 画模型下拉)。逐项对 Windows:
 *   App.tsx L99-104 / L506-524 / L1134-1135 · SetupWizard.tsx L35-36 / L107-121 / L135-149 / L201-226 / L300-312 ·
 *   SettingsPanel.tsx L181-206(页签那一段的两条在 tests/fix27-settings-kernel-providers.test.ts ②a 补 / ②c, 这里不重复)。
 * Windows 基准只读:G:/hmh-desktop-wtA7/apps/desktop/renderer/src/{App.tsx,SetupWizard.tsx,i18n.ts,app.css}
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ets = join(here, '..', 'entry', 'src', 'main', 'ets')
const lf = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const read = (...p: string[]): string => lf(join(ets, ...p))
const count = (src: string, needle: string): number => src.split(needle).length - 1
const once = (src: string, needle: string, label: string): void => { assert.equal(count(src, needle), 1, `${label}: 应恰好一次`) }
/** 从某个成员的头一行到它的收尾(缩进 2 格的 }) */
const body = (text: string, head: string): string => {
  const a = text.indexOf(head)
  assert.ok(a >= 0, `${head.slice(0, 60)} 还在`)
  const b = text.indexOf('\n  }\n', a)
  assert.ok(b > a, `${head.slice(0, 60)} 的收尾还在`)
  return text.slice(a, b)
}
const WIN = 'G:/hmh-desktop-wtA7/apps/desktop/renderer/src/'
const sp = read('pages', 'SettingsPage.ets')
const wiz = read('pages', 'Wizard.ets')
const ix = read('pages', 'Index.ets')
const setup = read('components', 'ProviderSetup.ets')
const pmm = read('components', 'ProviderModelMenu.ets')
const i18n = read('model', 'I18n.ets')
const firstRun = read('model', 'FirstRun.ets')
const winWiz = lf(WIN + 'SetupWizard.tsx')
const winApp = lf(WIN + 'App.tsx')
const winI18n = lf(WIN + 'i18n.ts')
const winCss = lf(WIN + 'app.css')

test('LOC-F3m 表单状态只有一个家: 组件从 AppStorage 取(Windows 在 App 组件里);设置页与向导都不再自己存表单字段', () => {
  once(setup, "AppStorage.get<ProviderSetupState>('providerSetupState')", '组件读状态')
  const d = /export function dispatchSetup\(e: ProviderSetupEvent\): void \{([\s\S]*?)\n\}/.exec(setup)
  assert.ok(d, 'dispatchSetup 缺失')
  assert.ok(d![1].includes("AppStorage.setOrCreate('providerSetupState', providerSetupReducer(setupState(), e))"), '派发 = 过一遍状态机再写回')
  assert.ok(d![1].includes("AppStorage.setOrCreate('providerSetupRev', (AppStorage.get<number>('providerSetupRev') ?? 0) + 1)"), '每派发一次把计数加一(向导底部的保存钮靠它重算)')
  for (const [name, text] of [['设置页', sp], ['向导', wiz]] as Array<[string, string]>) {
    once(text, "import { ProviderSetup, dispatchSetup, setupState } from '../components/ProviderSetup'", `${name}: 组件的三个入口`)
    // 清表单与取表单(默认选中第一张免费卡片是组件自己在 aboutToAppear 里做的, 两个宿主都不用管;见下面「向导进配置页」那条)
    once(text, "import { evReset, providerInputOf } from '../model/ProviderPresets'", `${name}: 清表单与取表单`)
    for (const gone of ['@State fName', '@State fUrl', '@State fModel', '@State fKey', '@State pvName', '@State pvUrl', '@State pvModel', '@State pvKey']) {
      assert.equal(text.includes(gone), false, `${name}: 还自己存着表单字段 ${gone}`)
    }
    assert.equal(text.includes('validateProviderForm('), false, `${name}: 还在用旧表单的校验`)
    assert.equal(text.includes('interface FieldOpts'), false, `${name}: 旧表单的参数类型还在`)
    once(text, 'const input = providerInputOf(setupState())', `${name}: 保存前从组件的状态取表单`)
  }
  // 清表单: 设置页在保存成功之后(一处);向导两处 —— 保存成功之后、关闭向导的时候
  once(sp, 'dispatchSetup(evReset())', '设置页: 保存成功后清表单')
  assert.equal(count(wiz, 'dispatchSetup(evReset())'), 2, '向导: 保存成功后 + 关闭时各清一次')
  // 输入框里的按键: 这台平台上输入框聚焦时按键不往祖先冒泡(Windows: Esc 经全局监听关面板), 所以组件把输入框的按键交回宿主 ——
  //   设置页接的是页面的 inputKey(Esc / Ctrl+, 关面板);向导不传, 输入框走自己的默认行为
  once(sp, 'onInputKey: (e: KeyEvent): boolean => this.inputKey(e)', '设置页: 输入框的按键交回页面')
  assert.ok(sp.includes('private inputKey(e: KeyEvent): boolean {') && sp.slice(sp.indexOf('private inputKey(e: KeyEvent): boolean {'), sp.indexOf('private inputKey(e: KeyEvent): boolean {') + 900).includes("code === KEY.ESC"), '设置页的 inputKey 认 Esc')
  once(setup, '.onKeyEvent((e: KeyEvent): boolean => { return this.onInputKey(e) })', '组件: 输入框的按键先交给宿主')
  assert.equal(count(wiz, 'onInputKey:'), 0, '向导不接输入框的按键')
  assert.ok(winApp.includes('const [providerSetup, dispatchProviderSetup] = useReducer(providerSetupReducer, INITIAL_PROVIDER_SETUP);'), 'Windows: 表单状态在 App 里(写法变了)')
})

test('LOC-F3m 向导进配置页 = Windows SetupWizard.tsx L107-121: 还在查 / 已有可用密钥(片刻后进完成页)/ 要配置 三个值;离开页面后查回来的不作数', () => {
  assert.ok(winWiz.includes('const [providersReady, setProvidersReady] = useState<boolean | null>(null);'), 'Windows providersReady 的三个值变了')
  once(wiz, '@State providersKnown: boolean = false', '已查完(Windows 的 null = 还没查完)')
  once(wiz, '@State providersReady: boolean = false', '已有可用密钥')
  once(wiz, "@StorageProp('providerSetupRev') setupRev: number = 0", '向导读表单的计数')
  const e = body(wiz, '  private enterConfig(): void {')
  assert.ok(e.includes('this.providersKnown = false') && e.includes('this.providersReady = false'), '进配置页先回到「还在查」(Windows: setProvidersReady(null))')
  assert.ok(e.includes("this.store.api().getJson<Object>('/api/state')"), '查 providers')
  assert.ok(e.includes('const has = rows.some((r) => r.hasKey === true)'), '有密钥 = 可跳过')
  assert.ok(e.includes("this.providersReady = configCanSkip(has, 'local', '')"), '已有可用密钥')
  assert.ok(e.includes("if (this.providersReady) {\n        this.hold(CONFIG_SKIP_HOLD_MS, 'config', 'done')\n      }"), '已有可用密钥 → 片刻后进完成页(没有密钥不停留)')
  assert.match(firstRun, /export const CONFIG_SKIP_HOLD_MS = 500\b/, '停顿 500 毫秒')
  assert.ok(winWiz.includes("setTimeout(() => { if (alive && pageRef.current === 'config') go('done'); }, 500);"), 'Windows 的 500 毫秒 / 还在配置页才跳, 变了')
  assert.equal(count(e, "if (!this.alive || this.page !== 'config') {"), 2, '离开配置页之后查回来的结果不作数(Windows alive)')
  // 与 Windows 不同的两支, 如实登记(两边都让它出配置组件, 不卡在「加载中」)
  assert.ok(e.includes("if (this.store.baseUrl === '' && !this.store.isDemo()) {\n      this.providersKnown = true\n      return\n    }"), '没连上内核: 不查, 直接出配置组件(Windows 那边等 host ready)')
  assert.ok(/\.catch\(\(\) => \{[\s\S]*?this\.providersReady = false/.test(e), '没读到状态: 照常出配置组件(Windows 那边会一直等)')
  // OKEY5(表单第一次摆出来、里面什么都没选):默认选中第一张免费卡片, 三步直接就在眼前 —— Windows SetupWizard.tsx 的 freeDefaultGiven 那个 effect;
  //   这边放在组件里(aboutToAppear 调 ensureDefaultPick):向导的配置页、设置页「添加模型服务」、一个服务商都没有, 三个入口同一个规矩, 宿主不用各写一份
  assert.ok(winWiz.includes("if (page !== 'config' || providersReady !== false || freeDefaultGiven.current) return;"), 'Windows 默认选免费卡片的时机变了')
  assert.ok(winWiz.includes("if (providerSetup.pickedId === null) dispatchProviderSetup({ type: 'pick', id: freePresets()[0]?.id ?? 'zhipu', via: 'free' });"), 'Windows 默认选中哪一张变了')
  const pickAt = setup.indexOf('export function ensureDefaultPick(): void {')
  assert.ok(pickAt > 0, 'ensureDefaultPick 缺失')
  const pick = setup.slice(pickAt, setup.indexOf('\n}\n', pickAt))
  assert.ok(pick.includes('if (setupState().pickedId !== null) {') && pick.includes("dispatchSetup(evPick(FREE_CARD_ORDER[0], 'free'))") && !pick.includes('focusMenuNode'), '已经选过就不动;没选过 = 第一张免费卡片(智谱 GLM, FREE_CARD_ORDER 的第一个);不自动聚焦密钥框(这个平台上程序化聚焦可能带出软键盘盖住表单, 真机 2027-01-01 02:08; Windows 那边聚焦, 有意的差异)')
  const appear = body(setup, '  aboutToAppear(): void {')
  assert.ok(appear.indexOf('ensureDefaultPick()') > 0 && appear.indexOf('ensureDefaultPick()') < appear.indexOf('this.st = setupState()'), '组件一挂上、读状态之前就给默认选中')
  assert.equal(count(wiz, 'ensureDefaultPick('), 0, '向导不再自己写一份(三个入口同一个规矩)')
})

test('LOC-F3m 向导底部操作条 = Windows SetupWizard.tsx L201-226: 「跳过」与「保存并继续」只在要配置时出现;保存钮表单没填全是灰的', () => {
  assert.ok(winWiz.includes('{page === \'config\' && providersReady === false && <button type="button" className="btn ghost" onClick={() => go(\'done\')}>{W.skipConfig}</button>}'), 'Windows 跳过钮变了')
  assert.ok(winWiz.includes('<button type="button" className="btn primary" data-testid="wizard-save-provider" disabled={providerInputOf(providerSetup) === null} onClick={() => void saveProvider()}>{W.saveAndContinue}</button>'), 'Windows 保存钮变了')
  const skip = wiz.indexOf("if (this.page === 'config' && this.mode === 'local' && this.providersKnown && !this.providersReady) {")
  assert.ok(skip > 0, '跳过钮的条件缺失')
  const skipTap = wiz.indexOf(".onClick(() => this.go('done'))", skip)
  assert.ok(skipTap > skip && skipTap - skip < 700 && wiz.slice(skip, skipTap).includes("this.L('wiz.skipConfig')"), '跳过钮: 文字「跳过配置」, 点了直接进完成页(Windows go(\'done\'))')
  // 保存钮: 与 primaryBtn 同款(accent 实底 · onAccent · medium · min-h 28 · pad 0 12 · r8), 但直接写在 build() 里 ——
  //   取证机实测教训(LOC-F3m 设备实测第 4 条): 写成 builder 的第三个值参 `providerInputOf(setupState()) !== null` 时表单填完了钮还是灰的:
  //   那个式子没有任何状态依赖(表单状态在 AppStorage 里, setupState() 是普通函数), 外面 if 的条件又一直是真、分支不重建。
  //   现在: 颜色 / 描边这几行读 this.setupRev(@StorageProp, 配置组件每派发一次加一)→ 有依赖 → 重算。
  const foot = wiz.indexOf("} else if (this.page === 'config') {")
  assert.ok(foot > 0, '本机模式的配置页分支缺失')
  const footEnd = wiz.indexOf("} else if (this.page === 'done') {", foot)
  const f = wiz.slice(foot, footEnd)
  assert.ok(f.includes('if (this.providersKnown && !this.providersReady) {'), '保存钮的条件: 还在查 / 已有可用密钥时不画')
  assert.ok(f.includes("Text(this.L('wiz.saveAndContinue'))"), '保存并继续直接写在 build() 里(不经过 builder)')
  //   能点时与 primaryBtn 同款(accent 实底 · onAccent · medium · min-h 28 · pad 0 12 · r8);POL1b 起不能点 = 禁用的描边钮的样子(见下一条)
  assert.ok(f.includes('Th.c.accent : Th.c.bgElevated)))') && f.includes('.constraintSize({ minHeight: 28 })') && f.includes('.padding({ left: 12, right: 12 })') && f.includes('.borderRadius(8)') && f.includes('.fontWeight(FontWeight.Medium)'), '与 primaryBtn 同款')
  assert.ok(f.includes('.fontColor(this.tc(this.setupSavable(this.setupRev) ? Th.c.onAccent : Th.c.label))') && f.includes(': Th.c.bgElevated)))') && f.includes('.border({ width: this.setupSavable(this.setupRev) ? 0 : 1, color: this.tc(Th.c.stroke) })'), '不能点 = 与禁用的描边钮同一个样子(POL1b);表达式里读 setupRev(有依赖才重算)')
  assert.ok(f.includes('.onClick(() => {\n                  if (this.setupSavable(this.setupRev)) {\n                    this.saveConfigPage()\n                  }\n                })'), '不能点 = 点了不动')
  assert.equal(count(wiz, 'this.setupSavable(this.setupRev)'), 4, '字色 / 底色 / 描边 / 点击各读一次(四处都要带依赖;POL1b 起不靠不透明度)')
  assert.equal(count(wiz, 'providerInputOf(setupState()) !== null'), 1, '「填全了」的判断只在 setupSavable 里一处(saveProvider 走的是 input === null)')
  const sav = body(wiz, '  private setupSavable(rev: number): boolean {')
  assert.ok(sav.includes('return rev >= 0 && providerInputOf(setupState()) !== null'), 'setupSavable: rev 只为建立依赖, 判断看表单')
  assert.equal(count(wiz, "this.L('wiz.saveAndContinue')"), 2, '「保存并继续」两处: 远程模式(原有)+ 本机模式(LOC-F3m)')
  const save = body(wiz, '  private saveConfigPage(): void {')
  assert.ok(save.includes('void this.saveProvider()'), '本机模式走 saveProvider')
  // primaryBtn 回到原样(两参):别的调用处没有「能不能点」这回事
  once(wiz, '  primaryBtn(label: string, onTap: () => void) {', 'primaryBtn 两个参数(与改动前逐字相同)')
  assert.equal(count(wiz, 'primaryBtn(label: string, onTap: () => void, enabled: boolean = true)'), 0, '带默认值参数的 primaryBtn 已去掉')
  assert.equal(count(wiz, '.opacity(enabled ? 1 : 0.4)'), 0, '「能不能点」不再挂在 primaryBtn 上')
  assert.ok(winCss.includes('.btn:disabled { opacity: 0.4; }'), 'Windows .btn:disabled 的写法变了')
})

test('LOC-F3m 向导配置页正文 = Windows SetupWizard.tsx L300-312: 标题 → 说明 → (还在查: 一行加载中 | 要配置: 紧凑布局的配置组件 + 结果那一句)', () => {
  assert.ok(winWiz.includes("{providersReady === null && <p className=\"wizard-text\">{hostState === 'ready' ? L.dock.loading : L.status.starting}…</p>}"), 'Windows 的加载行变了')
  assert.ok(winWiz.includes('{providersReady === false && (\n              <>\n                <ProviderSetup L={L} locale={locale} state={providerSetup} dispatch={dispatchProviderSetup} compact />\n                {formHint !== \'\' && <div className="wizard-note" role="status">{formHint}</div>}\n              </>\n            )}'), 'Windows 配置页正文的写法变了')
  const c = body(wiz, '  configBody() {')
  assert.ok(c.includes("} else if (!this.providersKnown) {") && c.includes("this.pageText(this.L('dock.loading'))"), '还在查: 一行「加载中」')
  assert.ok(c.includes("} else if (!this.providersReady) {"), '要配置才出组件;已有可用密钥时正文是空的(等那 500 毫秒)')
  once(wiz, 'ProviderSetup({ locale: this.locale, compact: true })', '紧凑布局;不给保存钮文字 = 保存钮在底部操作条')
  assert.ok(c.includes("if (this.formHint !== '') {\n            this.noteBox(this.formHint)\n          }"), '结果那一句 = wizard-note(role=status)')
  assert.equal(c.includes(".id('pv-save')"), false, '向导正文里不该有组件自己的保存钮')
  assert.ok(setup.includes("if (this.saveLabel !== '') {") && setup.includes("saveLabel: string = ''"), '组件: 没给文字就不画保存钮')
  assert.ok(lf(WIN + 'components/ProviderSetup.tsx').includes('save?: { label: string; run: () => void } | undefined;'), 'Windows save 参数的写法变了(不传 = 向导)')
})

test('LOC-F3m 向导保存 = Windows SetupWizard.tsx L135-149: 没填全 → 「必填」;成功 → 一句结果 + 清表单 + 重读主界面 + 进完成页;失败 → 带原因的那一句', () => {
  const s = body(wiz, '  private async saveProvider(): Promise<void> {')
  assert.ok(s.includes("this.formHint = this.L('set.required')"), '没填全的提示')
  assert.ok(s.includes("this.formHint = this.L('set.saveFailed').replace('{e}', res.error)"), '失败带原因')
  assert.ok(s.includes('this.savedLine = providerSavedHint(res, S)'), '成功的那一句')
  assert.ok(s.includes('saveProviderThenSelect(this.store.api(), { name: input.name, baseUrl: input.baseUrl, model: input.model, apiKey: input.apiKey })'), '保存调用')
  const clear = s.indexOf('dispatchSetup(evReset())')
  const refresh = s.indexOf('await this.refreshMainState()')
  const done = s.lastIndexOf("this.go('done')")
  assert.ok(clear > 0 && refresh > clear && done > refresh, '顺序: 清表单 → 重读主界面 → 进完成页')
  assert.ok(winWiz.includes('if (input === null) { setFormHint(L.settings.required); return; }'), 'Windows 没填全的那一支变了')
  assert.ok(winWiz.includes('} else setFormHint(L.settings.saveFailed(r.error));'), 'Windows 失败的那一支变了')
  assert.ok(winWiz.includes('onProviderSaved?.();\n      // 表单清空(密钥不留在内存里的表单上),与设置页保存后的做法一致\n      dispatchProviderSetup({ type: \'reset\' });\n      go(\'done\');'), 'Windows 成功那一支的顺序变了')
  assert.ok(winApp.includes('onClose={() => { setWizardOpen(false); dispatchProviderSetup({ type: \'reset\' }); }} onProviderSaved={() => { void refreshProviders(); }}'), 'Windows 向导的 onClose / onProviderSaved 变了')
  // 空密钥 = 不带字段 = 保留已存密钥(Windows: apiKey === '' ? { name, baseUrl, model } : { …, apiKey })
  const mr = read('model', 'ModelRoute.ets')
  const saveAt = mr.indexOf('export async function saveProviderThenSelect(')
  assert.ok(saveAt > 0, 'ModelRoute.saveProviderThenSelect 还在')
  const saveFn = mr.slice(saveAt, mr.indexOf("let cur = ''", saveAt))
  assert.ok(saveFn.includes("if (input.apiKey.trim() !== '') {\n    body.apiKey = input.apiKey.trim()\n  }"), 'ModelRoute: 密钥为空不带字段')
})

test('LOC-F3m 向导关闭 = 清表单(Windows App.tsx L1134-1135: onClose → reset)', () => {
  const c = body(wiz, '  private close(): void {')
  assert.ok(c.includes('dispatchSetup(evReset())'), '关闭向导时清表单(密钥不留在内存里)')
})

test('LOC-F3m 根层画模型下拉(Windows: 菜单是 portal, 挂在表单之外): Index 持有开合 / 位置 / 条目, 与其它菜单同一套机制', () => {
  once(ix, "@StorageLink('pvMenuOpen') pvMenuOpen: boolean = false", '开合与表单双向共用')
  once(ix, "@StorageProp('pvMenuRev') @Watch('onPvMenu') pvMenuRev: number = 0", '表单写完位置 / 条目加一, 根层跟着抄')
  once(ix, '@State pvMenuBox: ModelMenuBox = new ModelMenuBox()', '位置与高度上限')
  once(ix, '@State pvMenuItems: MenuItem[] = []', '条目')
  const copy = body(ix, '  private onPvMenu(): void {')
  assert.ok(copy.includes("const box = AppStorage.get<ModelMenuBox>('pvMenuBox')") && copy.includes('this.pvMenuBox = box'), '抄位置')
  assert.ok(copy.includes("const items = AppStorage.get<MenuItem[]>('pvMenuItems')") && copy.includes('this.pvMenuItems = items'), '抄条目')
  once(ix, "ProviderModelMenu({ items: this.pvMenuItems, box: this.pvMenuBox, onClose: () => { this.closeMenus() } })", '画在根层')
  assert.ok(ix.includes('.position({ x: this.pvMenuBox.left, y: this.pvMenuBox.top })\n        .zIndex(200)'), '位置 = 表单算好的左上角;层级同其它菜单')
  const any = body(ix, '  private anyMenuOpen(): boolean {')
  assert.ok(any.includes('|| this.pvMenuOpen'), '开着时也铺透明遮罩(点外面关)')
  assert.ok(body(ix, '  private closeMenus(): void {').includes('this.pvMenuOpen = false'), '一并关')
  // 表单那一侧: 打开时把位置 / 条目写进 AppStorage
  const open = body(setup, '  private openModelMenu(keyboard: boolean): void {')
  for (const s of ["AppStorage.setOrCreate('pvMenuBox'", "AppStorage.setOrCreate('pvMenuItems'", "AppStorage.setOrCreate('pvMenuRev'", 'this.menuOpen = true']) {
    assert.ok(open.includes(s), `表单打开菜单时要写: ${s}`)
  }
  assert.ok(open.includes('placeModelMenu(') && open.includes('modelMenuHeight('), '位置与高度走 model/ProviderSetupView 的算法')
  assert.ok(pmm.includes("focusId: 'mk-pv-model', returnFocusId: 'pv-model'"), '菜单本体还是 AppMenu(认键盘、关掉还焦点给模型钮)')
  once(setup, "@StorageProp('menuRev') @Watch('onMenuPick') menuRev: number = 0", '选中: AppMenu 写 pvMenuPick 再把 menuRev 加一')
})

test('LOC-F3m I18n: 「必填」那句照 Windows settings.required 的原话;旧四字段表单的九个键随表单删掉(Windows 自 KEY1 起没有);保存失败 / 结果那几句原样', () => {
  const req = [...winI18n.matchAll(/^    required: '([^']+)',$/gm)].map((m) => m[1])
  assert.deepEqual(req, ['名称、接口地址、模型必填', 'Name, server address and model are required'], 'Windows settings.required 变了(zh / en)')
  assert.ok(i18n.includes(`'set.required': '${req[0]}'`) && i18n.includes(`'set.required': '${req[1]}'`), '深开鸿「必填」没照 Windows 的原话')
  for (const k of ['set.providerName', 'set.providerBaseUrl', 'set.providerModel', 'set.providerApiKey', 'set.providerKeyPh', 'set.providerBaseUrlPh', 'set.providerModelPh', 'set.providerNamePh', 'set.saveProvider']) {
    assert.equal(i18n.includes(`'${k}':`), false, `${k} 应已删除(LOC-F3m)`)
    const bare = k.replace(/^set\./, '')
    assert.equal(new RegExp(`^    ${bare}: `, 'm').test(winI18n), false, `Windows i18n.ts 出现了 ${bare}?(它自 KEY1 起没有这些键)`)
  }
  for (const s of ["'set.saveFailed': '保存失败:{e}'", "'set.saveFailed': 'Save failed: {e}'", "'set.savedAndSelected': '已保存并选用 {n}'", "'set.savedAndSelected': 'Saved and selected {n}'"]) {
    assert.ok(i18n.includes(s), `I18n 缺 ${s}`)
  }
  // 新表单的文案单独成表(model/ProviderSetupText.ets), 两个页面从那里取
  once(sp, "import { setupText } from '../model/ProviderSetupText'", '设置页引入新表单的文案表')
  once(sp, 'private T(key: string): string {\n    return setupText(key, this.locale)\n  }', '设置页的取词出口')
  once(sp, "this.groupTitle({ title: this.T('setupAdd') })", '组标题「添加模型服务」')
})

test('LOC-F3m 「添加模型服务」小钮 = Windows .btn.sm(app.css L59-66 + L79)放在 .provider-add-row(panels.css L110);配置组件的卡 = .settings-cell', () => {
  const css = lf(WIN + 'app.css')
  const panels = lf(WIN + 'panels.css')
  assert.ok(css.includes('.btn.sm { min-height: var(--hmh-control-h-sm); padding: 0 8px; border-radius: var(--hmh-radius-6); font: var(--hmh-text-callout); }'), 'Windows .btn.sm 变了')
  assert.ok(css.includes('  min-height: var(--hmh-control-h); padding: 0 12px;\n  border: var(--hmh-stroke) solid var(--hmh-border); border-radius: var(--hmh-radius-8);\n  background: var(--hmh-bg-elevated); box-shadow: var(--hmh-shadow-sm);'), 'Windows .btn 变了')
  assert.ok(panels.includes('.provider-add-row { display: flex; padding: 0 2px; }'), 'Windows .provider-add-row 变了')
  assert.ok(panels.includes('.settings-cell { background: var(--hmh-bg-grouped-cell); border-radius: var(--hmh-radius-10); padding: var(--hmh-space-xs) 0; box-shadow: var(--hmh-shadow-sm); }'), 'Windows .settings-cell 变了')
  assert.ok(panels.includes('.settings-note { padding: 0 4px; font: var(--hmh-text-callout); line-height: 1.55; color: var(--hmh-label-secondary); flex-shrink: 0; }'), 'Windows .settings-note 变了')
  const at = sp.indexOf(".id('pv-add')")
  assert.ok(at > 0, '小钮缺失')
  const btn = sp.slice(sp.lastIndexOf('Row({ space: 6 }) {', at), at)
  for (const s of [
    "LucideIcon({ name: 'plus', side: 12, color: this.tc(Th.c.label) })",   // <Icon name="plus" size={12} />; .btn gap 6
    "Text(this.T('setupAdd'))", '.fontSize(Metrics.fontCallout)', '.fontColor(this.tc(Th.c.label))',   // 字 = callout、色 label
    '.height(Metrics.controlHSm)', '.padding({ left: 8, right: 8 })', '.borderRadius(Metrics.radiusSm)',   // 22 高 · 0 8 · 圆角 6
    '.backgroundColor(this.tc(Th.c.bgElevated))', '.border({ width: 1, color: this.tc(Th.c.stroke) })',   // 白底 + 描边(0.5px border → 1px 满色)
    ".shadow({ radius: Th.shadow('sm').radius",
  ]) {
    assert.ok(btn.includes(s), `小钮缺: ${s}`)
  }
  const rowEnd = sp.indexOf('.padding({ left: 2, right: 2 })', at)
  assert.ok(rowEnd > at, '小钮所在的行缺内边距')
  const row = sp.slice(at, rowEnd)
  assert.ok(row.includes(".width('100%')"), '行: 占满(.provider-add-row display flex)')
  assert.ok(sp.slice(rowEnd, rowEnd + 80).includes('}'), '行的收尾还在')
  // 配置组件的卡 = .settings-cell:白卡底、圆角 10、上下内边距 4、shadow-sm
  const open = sp.indexOf('ProviderSetup({')
  const card = sp.slice(open, sp.indexOf('} else {', open))
  for (const s of ['.width(\'100%\')', '.padding({ top: 4, bottom: 4 })', '.backgroundColor(this.tc(Th.c.bgGroupedCell))', '.borderRadius(Metrics.radiusCard)', ".shadow({ radius: Th.shadow('sm').radius"]) {
    assert.ok(card.includes(s), `组件的卡缺: ${s}`)
  }
})
