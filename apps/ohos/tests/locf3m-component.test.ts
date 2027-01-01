/**
 * LOC-F3m 回归: 配置模型服务的组件与网络层的接线(读源码做断言; 写法同 tests/locf2-wiring.test.ts)。
 * 纯逻辑(预设表 / 状态机 / 探测判定 / 文案 / 菜单定位 / chip 颜色)见 tests/locf3m-{presets,probe,text,view}.test.ts;
 * 本文件只守界面那一层:密钥框是密码框、什么时候探测、密钥往哪里发、模型下拉挂在根层、布局数字、以及两个被改到的公共文件。
 * Windows 基准只读:G:/hmh-desktop-wtA7/apps/desktop/renderer/src/components/ProviderSetup.tsx、
 *   packages/host-adapter/src/provider-probe.ts、node_modules/lucide-react/dist/esm/icons/external-link.mjs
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
const WIN = 'G:/hmh-desktop-wtA7/'
const setup = read('components', 'ProviderSetup.ets')
const winSetup = lf(WIN + 'apps/desktop/renderer/src/components/ProviderSetup.tsx')
const winProbe = lf(WIN + 'packages/host-adapter/src/provider-probe.ts')
const winMenuUi = lf(WIN + 'apps/desktop/renderer/src/ui/Menu.tsx')
const winPopupCss = lf(WIN + 'apps/desktop/renderer/src/app.css')   // .pop-up(L113-118): 模型下拉钮的外观
/** 去掉注释行之后的源码(查「有没有显隐控件」这类词只看代码, 不看注释) */
const codeOf = (src: string): string => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n')

test('LOC-F3m 等待的时长与 Windows 相同: 防抖 600 毫秒, 密钥不足 16 位不边打边识别', () => {
  const wd = /const PROBE_DEBOUNCE_MS = (\d+);/.exec(winSetup)
  const wk = /const PROBE_MIN_KEY_LENGTH = (\d+);/.exec(winSetup)
  assert.ok(wd !== null && wk !== null, 'Windows 的两个常量换了名字 / 写法')
  assert.ok(setup.includes(`const PROBE_DEBOUNCE_MS: number = ${wd![1]}`), `防抖应是 ${wd![1]} 毫秒`)
  assert.ok(setup.includes(`const PROBE_MIN_KEY_LENGTH: number = ${wk![1]}`), `最短密钥应是 ${wk![1]} 位`)
})

test('LOC-F3m 硬规则: 密钥框是密码框, 没有显示明文的钮, 整个组件里只有它一个密码框', () => {
  assert.ok(setup.includes("label: this.T('setupApiKey'), value: this.st.apiKey, placeholder: this.T('setupKeyPh'), key: 'pv-key', mask: true,"), '密钥框这一行(mask: true)')
  assert.equal(count(setup, 'mask: true'), 1, '只有密钥框是密码框')
  assert.ok(setup.includes('.type(o.mask ? InputType.Password : InputType.Normal)'), '按 mask 决定是不是密码框')
  assert.ok(setup.includes('.showPasswordIcon(false)'), '关掉 ArkUI 自带的眼睛图标')
  assert.ok(!/显示|隐藏|\bShow\b|\bHide\b|\beye\b/i.test(codeOf(setup)), '组件的代码里出现显隐控件? 如实登记')
  assert.ok(/显示明文/.test(setup), '文件头写明了这条硬规则')
  assert.ok(winSetup.includes('<input ref={keyRef} type="password" className="text-field" data-testid="provider-api-key"'), 'Windows 的密钥框不再是 password(KEY5 起带 ref={keyRef}, 定义一次、两处渲染)')
  assert.equal(count(winSetup, 'type="password"'), 1, 'Windows 整个组件里也只有这一个密码框')
})

test('LOC-F3m 什么时候探测: 输入后排防抖(短于 16 位不排);粘贴 / 失焦立刻;改接口地址后排防抖', () => {
  const keyChange = setup.slice(setup.indexOf('private onKeyChange(v: string): void {'), setup.indexOf('private onKeyPaste(): void {'))
  assert.ok(keyChange.includes('this.dispatch(evKey(v))'), '先派发输入')
  assert.ok(keyChange.includes('if (this.pasted) {'), '粘贴已经安排了立刻探测, 这次输入不再排防抖')
  assert.ok(keyChange.includes('if (v.trim().length >= PROBE_MIN_KEY_LENGTH) {') && keyChange.includes('this.probeSoon()') && keyChange.includes('this.clearDebounce()'), '够长才排防抖, 不够就取消')
  assert.ok(setup.includes('}, PROBE_DEBOUNCE_MS)'), '防抖 600 毫秒之后开探')
  const now = setup.slice(at(setup, 'private probeNow(): void {'), at(setup, 'private onKeyChange(v: string): void {'))
  assert.ok(now.includes('this.pasted = false') && now.includes('}, 0)'), '立刻探测: 0 毫秒之后开探, 并清掉粘贴标记')
  assert.ok(setup.includes("blur: (): void => { this.probeNow() },"), '密钥框失焦立刻探测')
  assert.ok(setup.includes('paste: (): void => { this.onKeyPaste() }'), '密钥框粘贴立刻探测')
  assert.ok(setup.includes('.onPaste(() => o.paste())'), '输入框挂了粘贴事件')
  const url = setup.slice(at(setup, 'private onBaseUrlChange(v: string): void {'), at(setup, 'private chipLabel(id: ProviderId): string {'))
  assert.ok(url.includes('this.dispatch(evBaseUrl(v))') && url.includes('this.probeSoon()'), '改接口地址 → 防抖探测')
  // Windows 同一套: onChange 里 pasted 就返回, 否则按长度排 / 取消;onBlur 与 onPaste 都是 probeNow
  assert.ok(winSetup.includes('if (pasted.current) return;') && winSetup.includes('e.target.value.trim().length >= PROBE_MIN_KEY_LENGTH) probeSoon(); else clearDebounce();'), 'Windows 的规则变了')
  assert.ok(winSetup.includes('onBlur={probeNow} onPaste={() => { pasted.current = true; probeNow(); }}'), 'Windows 失焦 / 粘贴的规则变了')
})

test('LOC-F3m 探测怎么发: 各目标并行、同一组(地址, 密钥)只探一次、结果一次性交回状态机、卸载后不再交回', () => {
  assert.ok(setup.includes('const result: ProbeResult = await probeModels(providerFetch, target.baseUrl, key)'), '探测走 probeModels, 发请求的那一层是 net/ProviderHttp')
  assert.ok(setup.includes("const cacheKey = target.baseUrl + '\\n' + key"), '缓存键 = 地址 + 密钥')
  assert.ok(setup.includes('const results: ProbeResultFor[] = await Promise.all(asks)'), '各目标并行, 一次交回')
  assert.ok(setup.includes('this.dispatch(evProbeDone(run.key, run.pickedId, results))'), '结果连着 key / pickedId 交给状态机(它负责丢弃过期的)')
  assert.ok(setup.includes('if (!this.alive) {'), '组件卸载后结果不交回')
  assert.ok(setup.includes('if (run === null || run === this.running) {'), '同一个计划不重复跑')
  assert.ok(winSetup.includes('const cacheKey = `${target.baseUrl}\\n${probe.key}`;') && winSetup.includes('void Promise.all(probe.targets.map(ask))'), 'Windows 的探测写法变了')
})

test('LOC-F3m 取密钥的链接: 只在选了预设时出现, 地址只认预设表里的 id, 交给系统浏览器;尾图标 external-link 12 label-secondary', () => {
  assert.ok(setup.includes("if (this.pickedLabel() !== '') {"), '没有预设就没有链接')
  const open = setup.slice(at(setup, 'private openKeyPage(): void {'), at(setup, 'private openModelMenu(keyboard: boolean): void {'))
  assert.ok(open.includes('const url = keyPageFor(this.picked())'), '地址从预设表取')
  assert.ok(open.includes('if (url !== null && c !== null) {') && open.includes('c.openLink(url).catch('), '系统浏览器打开')
  assert.ok(setup.includes("LucideIcon({ name: 'external-link', side: 12, color: this.tc(Th.c.label2) })"), '尾图标')
  assert.ok(setup.includes('Text(keyPageText(this.pickedLabel(), this.locale))'), '链接文字 = 文案表里那一句')
  assert.ok(winSetup.includes('void bridge?.providerKeyPage(preset.id)') && winSetup.includes('{S.setupKeyPage(presetLabel(preset, locale))}<Icon name="external-link" size={12} />'), 'Windows 的链接写法变了')
})

test('LOC-F3m 服务商 chips(OKEY5 起免费的四家在「免费开始」的卡片里、不在 chips 里): 顺序 = 预设表里其余几家 + 自定义;方向键换服务商并绕回, 焦点跟着走;只有选中的那个可获焦', () => {
  // OKEY5: Windows `CHIPS = [...PROVIDER_PRESETS.filter((p) => !FREE_IDS.includes(p.id)).map((p) => p.id), 'custom']`;这里同名常量叫 OTHER_CHIPS(另一个 CHIPS 是免费卡片的顺序)
  assert.ok(setup.includes('const OTHER_CHIPS: ProviderId[] = PROVIDER_PRESETS.filter((p: ProviderPreset): boolean => FREE_CARD_ORDER.indexOf(p.id) < 0).map((p: ProviderPreset): ProviderId => p.id)') && setup.includes('OTHER_CHIPS.push(CUSTOM_ID)'), '顺序 = 预设表里其余几家 + 「自定义」')
  assert.ok(setup.includes("const CUSTOM_ID: ProviderId = 'custom'"), '「自定义」不是预设')
  const key = setup.slice(at(setup, 'private chipKey(e: KeyEvent, id: ProviderId): boolean {'), at(setup, 'private openKeyPage(): void {'))
  assert.ok(key.includes('e.keyCode === MK.RIGHT || e.keyCode === MK.DOWN') && key.includes('e.keyCode === MK.LEFT || e.keyCode === MK.UP'), '→ ↓ 下一家, ← ↑ 上一家')
  assert.ok(key.includes('const next = OTHER_CHIPS[(at + dir + OTHER_CHIPS.length) % OTHER_CHIPS.length]'), '首尾绕回')
  assert.ok(key.includes('this.dispatch(evPick(next))') && key.includes('this.focusChip(next)'), '选中并把焦点交给它')
  assert.ok(setup.includes('.focusable(this.st.pickedId === id)'), '只有选中的 chip 可获焦(Windows: 只有选中的在 Tab 序列里)')
  assert.ok(winSetup.includes("const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;"), 'Windows 方向键的规则变了')
  assert.ok(winSetup.includes("const CHIPS: readonly ProviderId[] = [...PROVIDER_PRESETS.filter((p) => !FREE_IDS.includes(p.id)).map((p) => p.id), 'custom'];"), 'Windows chips 的顺序变了')
})

test('LOC-F3m 模型行: 认出来了 = 下拉(点开不高亮, 钮上 ↓ ↑ / Enter / 空格 打开并高亮第一行);没认出来 = 文本框', () => {
  assert.ok(setup.includes('if (this.st.models.length > 0) {'), '有模型列表才是下拉')
  assert.ok(setup.includes(".onClick(() => { tipHide(); this.openModelMenu(false) })"), '鼠标点开: 不高亮(顺手收起悬停提示)')
  // Windows PopupButton 外面总包着一层 <Tip label=ariaLabel>(ui/Menu.tsx L285): 悬停 600ms 出「模型」;.pop-up 的底: 平时 bg-elevated、悬停 fill-secondary、按下 fill-primary(app.css L115-117)
  assert.ok(setup.includes(".onHover((h: boolean) => { this.hoverModel = h; tipHover('pv-model', this.T('setupModel'), h) })"), '模型下拉钮悬停出小提示「模型」')
  assert.ok(winMenuUi.includes('<Tip label={tip ?? (iconOnly === true ? `${ariaLabel}:${current?.label ?? \'\'}` : ariaLabel)}'), 'Windows 的 PopupButton 不再包 <Tip>')
  assert.ok(winPopupCss.includes('.pop-up:hover:not(:disabled) { box-shadow: inset 0 0 0 999px var(--hmh-fill-secondary), var(--hmh-shadow-sm); }') && winPopupCss.includes('.pop-up:active:not(:disabled) { box-shadow: inset 0 0 0 999px var(--hmh-fill-primary); }'), 'Windows .pop-up 的悬停 / 按下规则变了(app.css)')
  assert.ok(setup.includes('.backgroundColor(this.tc(popupFill(this.hoverModel, this.pressedModel, Th.isDark)))'), '下拉钮的底走 popupFill(平时 bg-elevated · 悬停 fill-secondary · 按下 fill-primary)')
  assert.ok(!setup.includes('chipFill(false, true'), '下拉钮的悬停不该借 chip 的 fill-primary(Windows 的 .pop-up 悬停是 fill-secondary)')
  assert.ok(setup.includes("@State pressedModel: boolean = false"), '按下态')
  // 下拉那一段 = @Builder modelControl()(OKEY5 起:底栏那条路的 modelRow 与三步尾部的 tailModelRow 都用它)
  const popup = setup.slice(at(setup, 'if (this.st.models.length > 0) {'), at(setup, '  /** 模型行(Windows .setup-row'))
  assert.ok(/if \(e\.type === TouchType\.Down\) \{\s+this\.pressedModel = true/.test(popup) && popup.includes('this.pressedModel = false'), '按下 / 抬起 / 取消切换按下态(Windows :active)')
  assert.ok(popup.includes('.border({ width: 1, color: this.tc(this.focused === \'pv-model\' ? Th.c.accent : Th.c.stroke) })'), '下拉钮: 未聚焦 12% 黑描边(Windows 0.5px border 渲染成 1px 满色, 浅色实测 224,224,224), 聚焦强调色')
  const key = setup.slice(at(setup, 'private popupKey(e: KeyEvent): boolean {'), at(setup, 'private toggleAdvanced(): void {'))
  assert.ok(key.includes('e.keyCode === MK.DOWN || e.keyCode === MK.UP') && key.includes('e.keyCode === MK.ENTER || e.keyCode === MK.SPACE'), '↓ ↑ / Enter / 空格')
  assert.equal(count(key, 'this.openModelMenu(true)'), 2, '键盘打开: 高亮第一行')
  assert.ok(setup.includes("label: this.T('setupModel'), value: this.st.model, placeholder: this.T('setupModelPh'), key: 'pv-model', mask: false,"), '没有列表时是文本框')
  assert.ok(winMenuUi.includes("onKeyDown: (e) => {\n      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openMenu(true); }"), 'Windows 钮上的按键规则变了(ui/Menu.tsx useMenuTrigger)')
})

test('LOC-F3m 模型下拉挂在根层: 开合走 AppStorage pvMenuOpen(双向), 选中只认自己开着的那一次、先关再执行;位置按钮的左下方并限高', () => {
  assert.ok(setup.includes("@StorageLink('pvMenuOpen') menuOpen: boolean = false"), '开合双向共用')
  assert.ok(setup.includes("@StorageProp('menuRev') @Watch('onMenuPick') menuRev: number = 0"), 'AppMenu 选中后 menuRev 加一')
  const pick = setup.slice(at(setup, 'private onMenuPick(): void {'), at(setup, 'private popupKey(e: KeyEvent): boolean {'))
  assert.ok(pick.indexOf('if (!this.menuOpen) {') > 0 && pick.indexOf('this.menuOpen = false') > 0 && pick.indexOf("AppStorage.get<string>('pvMenuPick')") > 0 && pick.indexOf('this.dispatch(evModel(id))') > 0, '归属判断 → 关 → 取值 → 派发')
  const open = setup.slice(at(setup, 'private openModelMenu(keyboard: boolean): void {'), at(setup, 'private modelItems(): MenuItem[] {'))
  assert.ok(open.includes("TipAnchor.byId('pv-model')") && open.includes("TipAnchor.byId('p-root')") && open.includes('const r = toRootOffset(a, root)'), '位置 = 钮在窗口里的位置换到根层坐标')
  assert.ok(open.includes('const p = placeModelMenu(r.x, r.y, r.y + r.h, MODEL_MENU_W, natural, root.w, root.h)'), '左对齐、下方、限高')
  // 交给根层的那只盒子:四个字段逐个从算法结果里抄(位置 / 可视高度上限 / 自然高度 / 键盘打开的才高亮第一行), 计数加一才通知得到
  for (const s of ['box.left = p.left', 'box.top = p.top', 'box.maxH = p.maxH', 'box.naturalH = natural', 'box.startAtFirst = keyboard',
    "AppStorage.setOrCreate('pvMenuBox', box)", "AppStorage.setOrCreate('pvMenuItems', this.modelItems())", "AppStorage.setOrCreate('pvMenuRev', (AppStorage.get<number>('pvMenuRev') ?? 0) + 1)", 'this.menuOpen = true']) {
    assert.equal(count(open, s), 1, `打开菜单时要做: ${s}`)
  }
  assert.ok(open.indexOf("AppStorage.setOrCreate('pvMenuBox', box)") < open.indexOf("AppStorage.setOrCreate('pvMenuRev'") && open.indexOf("AppStorage.setOrCreate('pvMenuRev'") < open.indexOf('this.menuOpen = true'), '顺序: 先写位置与条目, 再加计数(根层这时候来抄), 最后才打开')
  assert.ok(open.includes('box.startAtFirst = keyboard'), '键盘打开的才高亮第一行')
  assert.ok(setup.includes("if (this.menuOpen) {\n      this.menuOpen = false\n    }"), '表单卸载时下拉一起收掉')
})

test('LOC-F3m 高级 / 保存: 「高级」默认收起、选「自定义」默认展开、换一家重新按默认来;不能保存时保存钮是灰的且点了不动', () => {
  const adv = setup.slice(at(setup, 'private advancedOpen(): boolean {'), at(setup, 'private statusLine(): string {'))
  assert.ok(adv.includes('return this.advPicked === this.picked() ? this.advOpen : this.st.pickedId === CUSTOM_ID'), '开合记在「当时选的那一家」上')
  const submit = setup.slice(at(setup, 'private submit(): void {'), at(setup, 'private saveKey(e: KeyEvent): boolean {'))
  assert.ok(submit.includes('if (this.savable()) {') && submit.includes('this.onSave()'), '能保存才调宿主')
  // POL1b(Windows .btn.primary:disabled):不能保存 = 去掉强调色底(白底 + 描边 + label 色), 不靠降透明度;禁用的钮不吃键盘焦点
  assert.ok(winPopupCss.includes('.btn.primary:disabled { background: var(--hmh-bg-elevated); color: var(--hmh-label); border-color: var(--hmh-border); box-shadow: var(--hmh-shadow-sm); }'), 'Windows 禁用主按钮的规则变了')
  assert.ok(setup.includes('.fontColor(this.tc(this.savable() ? Th.c.onAccent : Th.c.label))') && setup.includes(': Th.c.bgElevated)))') && setup.includes('.border({ width: this.savable() ? 0 : 1, color: this.tc(Th.c.stroke) })'), '不能保存 = 与禁用的描边钮同一个样子')
  assert.equal(setup.includes('.opacity(this.savable() ? 1 : 0.4)'), false, '不再靠 40% 不透明度表禁用')
  assert.ok(setup.includes('.focusable(this.savable())'), '禁用的保存钮不吃键盘焦点')
  assert.equal(count(setup, "if (this.saveLabel !== '') {"), 1, '传了保存钮的文字才画保存钮')
  assert.ok(winSetup.includes('const advancedOpen = advanced.picked === state.pickedId ? advanced.open : state.pickedId === \'custom\';'), 'Windows advancedOpen 的规则变了')
  assert.ok(winSetup.includes('const onSubmit = (e: FormEvent): void => { e.preventDefault(); if (savable) save.run(); };'), 'Windows 提交的规则变了')
})

test('LOC-F3m KEY3 镜像: 名称不合内核的规矩时, 名称行下面出一行引导(与 Windows .setup-field-note 同一套字、缩进 80);名称框空着时不出', () => {
  const bad = setup.slice(at(setup, 'private nameBad(): boolean {'), at(setup, '/** 「高级」此刻开着吗'))
  assert.ok(bad.includes("return this.st.name.trim() !== '' && !providerNameAccepted(this.st.name.trim())"), '名称框非空且内核收不下才算(名称框空着 = 用户还在输入, 不出)')
  const from = at(setup, "label: this.T('setupName')")
  const adv = setup.slice(from, from + 1600)
  const noteAt = at(adv, 'if (this.nameBad()) {')
  const note = adv.slice(noteAt, adv.indexOf('\n              }\n', noteAt))
  assert.ok(note.includes("Text(this.T('setupNameRule'))"), '文字取自文案表的 setupNameRule')
  for (const s of ['.fontSize(Metrics.fontCallout)', '.lineHeight(Metrics.fontCallout * 1.5)', '.fontColor(this.tc(Th.c.label2))', '.wordBreak(WordBreak.BREAK_ALL)', '.padding({ left: 80 })']) {
    assert.ok(note.includes(s), `引导行缺 ${s}`)
  }
  assert.equal(count(setup, 'if (this.nameBad()) {'), 1, '引导行只画一处(高级区里)')
  assert.ok(noteAt < adv.indexOf("label: this.T('setupBaseUrl')"), '位置: 名称行之后、接口地址行之前')
  assert.ok(winSetup.includes("const nameBad = state.name.trim() !== '' && !providerNameAccepted(state.name.trim());"), 'Windows nameBad 的规则变了')
  assert.ok(winSetup.includes('<div className="setup-field-note" id="provider-name-note" data-testid="provider-name-note">{S.setupNameRule}</div>'), 'Windows 的引导行变了')
  const css = lf(WIN + 'apps/desktop/renderer/src/panels.css')
  const rule = /\.setup-field-note \{([^}]*)\}/.exec(css)
  assert.ok(rule !== null, 'Windows panels.css 里没有 .setup-field-note')
  assert.ok(rule![1].includes('padding-left: 80px') && rule![1].includes('font: var(--hmh-text-callout)') && rule![1].includes('line-height: 1.5') && rule![1].includes('color: var(--hmh-label-secondary)'),
    'Windows .setup-field-note 的数字变了, 这边的引导行要跟着改')
})

test('LOC-F3m 状态行与卸载: 那句话取自文案表;卸载时取消没到时间的探测', () => {
  assert.ok(setup.includes('Text(this.statusLine())'), '状态行')
  // OKEY5:第三个参数 = 选中的是免费卡片(状态行后面带上「默认 …(免费)」)
  assert.ok(setup.includes('return statusText(this.st.status, this.locale, free)'), '取自文案表')
  assert.ok(setup.includes('this.alive = false') && setup.includes('this.clearDebounce()'), '卸载: 不再交回结果、取消防抖')
})

test('LOC-F3m 布局数字(出自 Windows 的真实渲染, 2026-12-13 量): 行 = 标签 64 + 间距 16;chip 24 高、内边距 10、间距 6;状态行左 80、空 15 有字 18;底部两列间距 12', () => {
  const must = [
    'Column({ space: 10 })',            // .provider-setup gap 10
    'Row({ space: 16 })',               // .setup-row gap = space-lg
    '.width(64)',                       // .setup-row > .settings-k flex 0 0 64
    '.lineHeight(Metrics.controlHSm)',  // chips 行的标签 24 高
    'space: { main: LengthMetrics.vp(6), cross: LengthMetrics.vp(6) }',   // .setup-chips gap 6
    'Row({ space: 4 })',                // .setup-keypage gap 4
    '.padding({ top: 2, bottom: 2 })',  // .setup-keypage padding 2 0
    ".padding({ left: 80 })",           // .setup-status padding-left 80
    '.height(15)',                      // .setup-status min-height 15
    'Metrics.fontCallout * 1.5',        // .setup-status line-height 1.5
    'Row({ space: 12 })',               // .setup-foot column-gap = space-md
    'Column({ space: 8 })',             // .setup-advanced-body gap = space-sm
    '.padding({ top: 8 })',             // .setup-advanced-body padding 8 0 0
    ".padding(this.compact ? 12 : { left: 12, right: 12, top: 8, bottom: 8 })",   // .provider-setup padding / .compact
    '.borderRadius(this.compact ? Metrics.radiusCard : 0)',                    // .compact radius 10
    ".width(this.freeOneRow ? 'calc(25% - 6vp)' : 'calc(50% - 4vp)')",   // .setup-free-cards 四等分 / 两列二等分, 间距 8(OKEY5)
    '.linearGradient(Th.solid(this.tc(this.st.pickedId === p.id ? Th.c.bgElevated : Th.c.accentFill)))',   // .setup-free-badge: accent-fill 的底, 选中时 bg-elevated(OKEY5)
    '.fontSize(Metrics.fontSubhead)',  // .setup-free-badge subheadline 11
    '.minFontSize(Metrics.fontSubhead)',   // 这个平台的字宽: 卡片名放不下时收到 11, 不截断(取证机 2026-12-31)
  ]
  for (const m of must) {
    assert.ok(setup.includes(m), `缺 ${m}`)
  }
  // chip 的两层(OKEY5 起整块在 if 里多缩进一层, 这里不钉缩进):外层 24 高 = 里层 22 + 描边 2(取证机实测教训: 曾写成 28, 整个 chips 容器比 Windows 高 8);里层内边距 9 + 1 = 10
  for (const re of [/\.height\(Metrics\.controlHSm \+ 2\)\s+\.padding\(1\)/, /\.height\(Metrics\.controlHSm\)\s+\.padding\(\{ left: 9, right: 9 \}\)/]) {
    assert.ok(re.test(setup), `缺 ${String(re)}`)
  }
  assert.equal(count(setup, '.height(Metrics.controlH)\n            .padding(1)'), 0, 'chip 外层不该是 28')
})

test('LOC-F3m 底栏的对齐 = Windows .setup-foot 的两列网格、垂直居中(panels.css):「高级」靠左;收起时 19 高居中在 28 里, 展开时正文首行相对行顶 27、保存钮在整个行高里居中', () => {
  const winPanels = lf(WIN + 'apps/desktop/renderer/src/panels.css')
  assert.ok(winPanels.includes('.setup-foot { display: grid; grid-template-columns: 1fr auto; grid-template-rows: auto 1fr; column-gap: var(--hmh-space-md); align-items: center; }'), 'Windows .setup-foot 的规则变了')
  // 取证机实测教训(LOC-F3m 设备实测): 曾写成摘要行「有保存钮就 28 高」+ 整行顶对齐 + 摘要在左列里居中 ——
  //   展开时正文首行相对行顶 36(Windows 27),「高级」不在标签列的最左。
  const foot = setup.slice(setup.indexOf('// ---- 底部('))
  assert.ok(foot.includes("Row({ space: 12 }) {"), '两列, 间距 12')
  assert.ok(foot.includes(".width('100%')\n      .alignItems(VerticalAlign.Center)\n    }"), '整行垂直居中(= align-items: center): 行高是两者里高的那个, 另一个居中')
  assert.ok(foot.includes(".width('100%')\n          .height(Metrics.calloutLH + 4)\n          .justifyContent(FlexAlign.Start)\n          .alignItems(VerticalAlign.Center)\n          if (this.advancedOpen()) {"), '「高级」那一行恒 19 高(Windows summary)、靠左')
  assert.equal(count(setup, ".height(this.saveLabel === '' ? Metrics.calloutLH + 4 : Metrics.controlH)"), 0, '摘要行的高度不再跟着有没有保存钮变')
  // 保存钮(OKEY5 起是 @Builder saveButton():底栏与三步的 ③ 画的是同一个)28 高、左右内边距 12
  const saveBtn = setup.slice(at(setup, '  saveButton() {'), at(setup, '  step1Content() {'))
  assert.ok(/\.height\(Metrics\.controlH\)\s+\.padding\(\{ left: 12, right: 12 \}\)/.test(saveBtn), '保存钮 28 高')
  assert.ok(foot.includes('this.saveButton()'), '底栏里画的是同一个保存钮')
  assert.equal(count(setup, "if (this.saveLabel !== '' && !this.freePicked()) {"), 1, '免费三步里保存钮在 ③ 那一行, 底栏里不再放')
  assert.equal(count(foot, '.alignItems(VerticalAlign.Top)'), 0, '底栏不顶对齐')
})

test('LOC-F3m 三步(KEY5 镜像, 取证机 2026-12-31 23:10 对着 Windows 的 keysetup-free-settings-zh.png 改): 编号在标签列那一格、正文与输入框左缘对齐;状态行与系统选好的模型跟在第 ② 步后面;模型行认出来才出;「其他服务商」靠左、箭头在前;密钥框只有一处定义', () => {
  const winPanels = lf(WIN + 'apps/desktop/renderer/src/panels.css')
  for (const s of [
    '.setup-step { display: flex; align-items: flex-start; gap: var(--hmh-space-lg); }',
    '.setup-step-no { flex: 0 0 64px; font: var(--hmh-text-body); font-weight: var(--hmh-weight-medium); line-height: 28px; color: var(--hmh-label-secondary); text-align: right;',
    '.setup-step-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--hmh-space-xs); }',
    '.setup-step-text { font: var(--hmh-text-body); line-height: 28px; color: var(--hmh-label); }',
    '.setup-step-tail { display: flex; flex-direction: column; gap: var(--hmh-space-xs); padding-left: 80px; }',
    '.setup-model-row > .settings-k { flex: 0 0 auto; }',
    '.setup-other summary { display: inline-flex; align-items: center; gap: 2px; padding: 2px 0; border-radius: var(--hmh-radius-4); list-style: none; font: var(--hmh-text-callout); color: var(--hmh-label); }',
    '.setup-steps { display: flex; flex-direction: column; gap: var(--hmh-space-sm); }',
  ]) {
    assert.ok(winPanels.includes(s), `Windows panels.css 的三步规则变了, 这边要跟着改: ${s.slice(0, 60)}`)
  }
  assert.ok(winSetup.includes('<summary><Icon name="chevron-right" size={12} />{S.setupOther}</summary>'), 'Windows「其他服务商」的摘要行变了(箭头在文字前)')
  assert.ok(winSetup.includes('{(state.models.length > 0 || state.model !== \'\') && ('), 'Windows 三步尾部里模型行的条件变了')
  // 编号列(.setup-step-no)+ 正文列(.setup-step-body)
  const stepRow = setup.slice(at(setup, 'struct StepRow {'), at(setup, 'export struct ProviderSetup {'))
  for (const s of ['Row({ space: 16 }) {', '.fontSize(Metrics.fontBody)', '.fontWeight(FontWeight.Medium)', '.lineHeight(Metrics.controlH)', '.fontColor(this.tc(Th.c.label2))', '.textAlign(TextAlign.End)', '.width(64)', 'Column({ space: 4 }) {', '.layoutWeight(1)', '.alignItems(VerticalAlign.Top)']) {
    assert.ok(stepRow.includes(s), `StepRow 缺 ${s}`)
  }
  // 三步的顺序:1 链接 → 2 一句话 + 密钥框 → 状态行 → (模型行, 认出来才出)→ 3 保存;整组间距 8
  const steps = setup.slice(at(setup, 'Column({ space: 8 }) {'), at(setup, '// ---- 「其他服务商」折叠行'))
  const order = ['StepRow({ num: \'1\'', 'StepRow({ num: \'2\'', 'this.statusRow()', "if (this.st.models.length > 0 || this.st.model !== '') {", 'this.tailModelRow()', 'StepRow({ num: \'3\''].map((s) => steps.indexOf(s))
  assert.ok(order.every((i) => i >= 0) && order.every((v, i) => i === 0 || v > order[i - 1]), `三步的顺序不对: ${JSON.stringify(order)}`)
  assert.equal(count(setup, "if (this.st.models.length > 0 || this.st.model !== '') {"), 1, '模型行只在这个条件下出一次(三步尾部)')
  // 第 ① 步链接:body 字、行高 28、没有上下内边距;第 ② 步:body 字、行高 28、间距 4, 下面就是 keyField
  const step1 = setup.slice(at(setup, '  step1Content() {'), at(setup, '  step2Content() {'))
  const step2 = setup.slice(at(setup, '  step2Content() {'), at(setup, '  step3Content() {'))
  assert.ok(step1.includes(".fontSize(Metrics.fontBody)\n        .lineHeight(Metrics.controlH)") && step1.includes('.padding({ top: 0, bottom: 0 })'), '第 ① 步链接的字号 / 行高 / 内边距')
  assert.ok(step2.includes('Column({ space: 4 }) {') && step2.includes(".fontSize(Metrics.fontBody)\n        .lineHeight(Metrics.controlH)") && step2.includes('this.keyField()'), '第 ② 步: 一句话 + 密钥框')
  assert.ok(step1.includes(".onClick(() => this.openKeyPage())") && step1.includes(".id('p-setup-step1')"), '第 ① 步点了去这家的密钥页')
  // 尾部两行都缩进 80(状态行自己带;模型行外面套一层带)
  const tailRows = setup.slice(at(setup, '  /** 三步尾部里的模型行'), setup.indexOf('  build() {', setup.indexOf('export struct ProviderSetup {')))
  assert.equal(count(tailRows, '.padding({ left: 80 })'), 2, '状态行与尾部模型行各缩进 80')
  // 「其他服务商」:靠左、箭头在文字前、展开转 90°
  const fold = setup.slice(at(setup, "// ---- 「其他服务商」折叠行"), at(setup, '// ---- 「其他服务商」的内容'))
  assert.ok(fold.indexOf("LucideIcon({ name: 'chevron-right'") >= 0 && fold.indexOf("LucideIcon({ name: 'chevron-right'") < fold.indexOf("Text(this.T('setupOther'))") && fold.includes('.alignSelf(ItemAlign.Start)') && !fold.includes('FlexAlign.End'), '「其他服务商」摘要行: 箭头在前、靠左')
  assert.ok(fold.includes('.rotate({ angle: this.otherOpenNow() ? 90 : 0 })') && fold.includes('.focusable(true)') && fold.includes(".id('p-setup-other')"), '展开转 90°、可聚焦')
  // 密钥框只有一处定义(Windows 的 keyInput 定义一次、两处渲染)
  assert.equal(count(setup, 'keyField() {'), 1, 'keyField 只定义一次')
  // 2027-01-01 的教训:下面这些调用曾被整块写进一行注释(重排脚本自己的文本被编辑工具粘在一起, 0e263fd 起「其他服务商」那条路
  //   没有模型行与状态行), 单测与设备编译都不报 —— 所以调用要在「去掉注释的代码」里数, 不在全文里数
  const code = codeOf(setup)
  assert.equal(count(code, 'this.keyField()'), 2, '密钥框在代码里渲染两处: 三步的 ② 与「其他服务商」')
  assert.equal(count(code, 'this.statusRow()'), 2, '状态行在代码里渲染两处: 三步尾部与「其他服务商」')
  assert.equal(count(code, 'this.modelRow()'), 1, '「其他服务商」那条路画模型行')
  assert.equal(count(code, 'this.tailModelRow()'), 1, '三步尾部画模型行')
  assert.equal(count(code, 'this.step1Content()') + count(code, 'this.step2Content()') + count(code, 'this.step3Content()'), 3, '三步的三个内容各画一次')
  assert.ok(/if \(!this\.freePicked\(\) && this\.st\.pickedId !== null\) \{\n\s+this\.modelRow\(\)\n\s+this\.statusRow\(\)\n\s+\}/.test(code), '「其他服务商」那条路: 选了服务商才画模型行与状态行')
  assert.equal(count(code, "if (!this.freePicked() && this.st.pickedId !== null) {"), 2, '还没选服务商时不出密钥框 / 模型行 / 状态行(Windows POL1a)')
  assert.ok(code.includes('.lineHeight(Metrics.fontCallout * 1.6)'), '免费卡片说明文字的行高 1.6(Windows .setup-free-note, POL1a)')
  // 2027-01-01 02:13 真机:「其他服务商」折叠行一直在, 内容(chips + 取密钥的链接)却被包在「没选免费卡片」的分支里 —— 选了免费卡片后点它没反应。
  //   Windows 的 otherBlock 画在三步之后, 选没选免费卡片都在:这边 chips 只看 otherOpenNow(), 密钥框另有自己的条件
  const after = code.slice(code.indexOf('.onClick(() => this.toggleOther())'))
  const iOpen = after.indexOf('if (this.otherOpenNow()) {')
  const iElse = after.indexOf('} else {')
  const iKey = after.indexOf("if (!this.freePicked() && this.st.pickedId !== null) {")
  assert.ok(iOpen > 0 && iOpen < iKey, '「其他服务商」的内容紧跟折叠行')
  assert.ok(iElse < 0 || iElse > iKey, '「其他服务商」的内容不在「没选免费卡片」的分支里(选了免费卡片后也要能展开)')
  assert.ok(winSetup.includes('<details className="setup-other" data-testid="provider-other" open={otherOpen}'), 'Windows 的 otherBlock 不再是三步之后那个 details')
})

test('LOC-F3m 密钥不进日志: 组件与网络层里没有任何一行日志提到密钥;网络层的失败只往外抛一句固定的话', () => {
  const http = read('net', 'ProviderHttp.ets')
  for (const [name, src] of [['ProviderSetup.ets', setup], ['ProviderHttp.ets', http]] as Array<[string, string]>) {
    const logs = src.split('\n').filter((l) => /console\.|hilog\./.test(l))
    for (const l of logs) {
      assert.ok(!/apiKey|run\.key|\.key\b|\bkey\b/.test(l.replace(/cursorKey|key: string/g, '')), `${name} 的日志里有密钥: ${l.trim()}`)
    }
  }
  assert.equal(http.split('\n').filter((l) => /console\.|hilog\./.test(l)).length, 0, '网络层不打日志')
  assert.equal(count(http, 'reject(NETWORK_FAIL)'), 2, '两处失败都只抛同一个固定的错(不带 SDK 的错误对象)')
  assert.ok(http.includes("const header: Record<string, string> = {\n      'Authorization': 'Bearer ' + apiKey,\n      'Accept': 'application/json'\n    }"), '请求头')
  assert.ok(http.includes('maxRedirects: 0'), '不跟随重定向')
  assert.ok(http.includes('method: http.RequestMethod.GET'), 'GET')
  assert.ok(http.includes('expectDataType: http.HttpDataType.STRING'), '回包取字符串(状态码与原文的判定在 model/ProviderProbe)')
  assert.ok(http.includes('connectTimeout: PROBE_TIMEOUT_MS') && http.includes('readTimeout: PROBE_TIMEOUT_MS'), '8 秒超时')
  assert.equal(count(http, 'req.destroy()'), 2, '回包与失败都释放请求')
  assert.ok(http.includes('const raw: RawResponse = { status: Number(resp.responseCode), body: body }'), '只回状态码与原文')
  assert.ok(http.includes("import { http } from '@kit.NetworkKit'"), '用系统的网络模块')
  assert.ok(winProbe.includes("redirect: 'error'") && winProbe.includes('Authorization: `Bearer ${apiKey}`') && winProbe.includes("Accept: 'application/json'"), 'Windows 发请求的那一处变了')
})

test('LOC-F3m 根层的模型菜单: 本体是 AppMenu;超过上限才套限高的滚动容器;光标一动就滚进视野', () => {
  const menu = read('components', 'ProviderModelMenu.ets')
  assert.ok(menu.includes("import { AppMenu, MenuItem } from './Menu'"), '本体是 AppMenu')
  for (const m of ["signalKey: 'pvMenuPick'", "cursorKey: 'pvMenuCursor'", "focusId: 'mk-pv-model'", "returnFocusId: 'pv-model'", 'startAtFirst: this.box.startAtFirst']) {
    assert.equal(count(menu, m), 2, `${m} 应在两个分支里各一次`)
  }
  assert.ok(menu.includes('if (this.box.maxH > 0 && this.box.naturalH > this.box.maxH) {'), '自然高度超过上限才限高')
  assert.ok(menu.includes('.constraintSize({ maxHeight: this.box.maxH })') && menu.includes('.scrollBar(BarState.Auto)') && menu.includes('.edgeEffect(EdgeEffect.None)'), '限高 + 滚动时才出现的滚动条')
  assert.ok(menu.includes('const to = modelMenuScroll(this.cursor, this.box.maxH, y)'), '光标行滚进视野的算法在纯模块里')
  assert.ok(menu.includes("if (this.cursor < 0 || this.box.maxH <= 0 || this.box.naturalH <= this.box.maxH) {"), '还没有光标 / 没限高 / 没超过上限 = 不滚')
  assert.ok(menu.includes('const y = this.scroller.currentOffset().yOffset') && menu.includes('if (to !== y) {\n      this.scroller.scrollTo({ xOffset: 0, yOffset: to })'), '读当前滚动位置, 要动才滚')
  assert.ok(menu.includes('@StorageProp(\'pvMenuCursor\') @Watch(\'onCursor\') cursor: number = -1'), 'AppMenu 一写光标这里就跟着算')
  assert.equal(count(menu, ".id('p-menu-provider-model')"), 2)
})

test('LOC-F3m AppMenu 多了一个可选项 cursorKey: 不传 = 一切照旧;传了 = 光标一动就写 AppMenu(键盘移光标与鼠标悬停都算)', () => {
  const menu = read('components', 'Menu.ets')
  assert.ok(menu.includes("@Prop cursorKey: string = ''"), '默认空 = 不写')
  assert.ok(menu.includes("    if (this.cursorKey !== '') {\n      AppStorage.setOrCreate(this.cursorKey, index)\n    }"), '空的宿主不通知')
  const tell = menu.slice(menu.indexOf('private tellCursor(index: number): void {'))
  assert.ok(tell.indexOf('if (this.cursorKey !== \'\') {') < 400, 'tellCursor 的定义')
  assert.equal(count(menu, 'this.tellCursor(index)'), 2, '键盘移光标(setCursor)与鼠标悬停各一处')
  const setCursor = menu.slice(menu.indexOf('private setCursor(index: number): void {'), menu.indexOf('private tellCursor(index: number): void {'))
  assert.ok(setCursor.includes('this.hover = this.items[index].id\n    this.tellCursor(index)'), 'setCursor 里通知')
  // POL4 起行列表在 @Builder menuBody 里(内容超高时装进 Scroll), 悬停处理跟着进了 builder —— 从它开头找
  const hover = menu.slice(menu.indexOf('.onHover((h: boolean) => {', menu.indexOf('menuBody() {')))
  assert.ok(hover.slice(0, 400).includes('this.tellCursor(index)'), '悬停里通知')
})

test('LOC-F3m 图标表新增 external-link: 路径与 Windows 用的 lucide-react 1.87.0 的原文逐字相同(三个子路径都用绝对 M)', () => {
  const src = lf(WIN + 'node_modules/lucide-react/dist/esm/icons/external-link.mjs')
  const parts = [...src.matchAll(/\["path", \{ d: "([^"]+)"/g)].map((m) => m[1])
  assert.equal(parts.length, 3, 'lucide-react 的 external-link 应是 3 个子路径')
  const joined = parts.join('')
  const icons = read('components', 'LucideIcon.ets')
  assert.ok(icons.includes(`['external-link', '${joined}'],`), '图标表里的 external-link 与 lucide-react 原文不同')
  assert.ok([...joined.matchAll(/M/g)].length === 3, '每个子路径都以绝对 M 起')
  const winIcons = lf(WIN + 'apps/desktop/renderer/src/icons.tsx')
  assert.ok(winIcons.includes("'external-link': ExternalLink"), 'Windows 图标表里的写法变了')
  assert.equal(count(icons, "'external-link'"), 1, '图标表里只有一行')
})

/** name 在源码里的位置(找不到就红) */
function at(src: string, name: string): number {
  const i = src.indexOf(name)
  assert.ok(i >= 0, `找不到 ${name}`)
  return i
}
