/**
 * 配置模型服务(LOC-F3m, 2026-12-13;OKEY5 2026-12-31 加「免费开始」)—— Windows components/ProviderSetup.tsx(ui/apple-design @ 1d08821、
 * 1305a9f 那一棒)的深开鸿 1:1:
 *   最上面「免费开始」:四张免费服务商卡片(智谱 GLM · 魔搭 · 硅基流动 · OpenRouter),点一张 = 选中它,卡片下面出现三步:
 *   ①「去官网拿密钥」(系统浏览器)→ ②「回来把密钥粘贴到这里」+ 密钥框 → ③「保存」。粘贴后系统认出是哪一家、取回模型列表、默认选好免费的模型。
 *   原来那一排服务商收进「其他服务商」折叠行(默认折叠;选中里面任意一家时自动展开)。「高级」照旧折叠。
 *   设置 › 模型服务与首启向导的配置页共用这一个组件;向导里用 compact(分组底 + 圆角 10), 保存钮在外面。
 *   复杂留给系统:接口地址取自预设、密钥对应哪家由系统识别、模型列表由系统拉取;用户只看到卡片、一个密钥框和一个保存。
 * 状态机在 model/ProviderPresets.ets(纯函数), 这里只派发事件、按计划发探测(net/ProviderHttp.ets);文案在 model/ProviderSetupText.ets;
 *   菜单定位与 chip / 卡片的颜色在 model/ProviderSetupView.ets。布局数字出自 Windows 的真实渲染(ui/apple-design, 2026-12-13 量)。
 * 与 Windows 写法不同的三处(平台所致, 行为不变):
 *   - 状态存在 AppStorage(Windows 在 App 组件里):设置面板关掉再打开, 填了一半的表单还在;
 *   - 模型下拉画在本页根层(Index.ets, 照输入区「+」菜单的先例):表单在设置页的滚动区 / 向导的卡片里, 画在自己身上会被裁;
 *   - 探测自带 8 秒超时, 不需要 Windows 那层给进程间通信兜底的 15 秒。
 * 硬规则(同 Windows):密钥框是密码框、没有显示明文的钮;密钥只发往预设地址或用户自己填的地址, 不落盘、不进日志。
 */
import { LengthMetrics, ColorMetrics } from '@kit.ArkUI'
import { Th, Metrics } from '../theme/Theme'
import { LucideIcon } from './LucideIcon'
import { MenuItem, focusMenuNode } from './Menu'
import { TipAnchor, toRootOffset, tipHover, tipHide } from './Tooltip'
import { WinEnv } from '../model/WinEnv'
import { MK } from '../model/MenuKeys'
import {
  PROVIDER_PRESETS, FREE_CARD_ORDER, ProviderPreset, ProviderId, PresetId, initialState, keyPageFor, providerInputOf, providerNameAccepted, providerSetupReducer,
  presetOf, presetLabel, freePresets, isFreeModel,
  evPick, evKey, evBaseUrl, evName, evModel, evProbeDone, evProbeStart,
  ProviderSetupEvent, ProviderSetupState, ProbeResult, ProbeResultFor, ProbeRun, ProbeTarget
} from '../model/ProviderPresets'
import { probeModels } from '../model/ProviderProbe'
import { providerFetch } from '../net/ProviderHttp'
import { keyPageText, setupText, statusText } from '../model/ProviderSetupText'
import { ModelMenuBox, chipFill, chipRing, modelMenuHeight, placeModelMenu, popupFill } from '../model/ProviderSetupView'

/** 最后一次改动之后停这么久再探测;粘贴 / 失焦 / 点 chip 不等 */
const PROBE_DEBOUNCE_MS: number = 600
/** 边打边识别没有意义:密钥短于这个长度不触发防抖探测(粘贴 / 失焦不看长度) */
const PROBE_MIN_KEY_LENGTH: number = 16
/** Windows ui.css L11 .menu min-width 200 */
const MODEL_MENU_W: number = 200
/** Windows app.css L51-54 .btn:focus-visible / panels.css L50 :focus-visible 的两种焦点环 */
const RING_BUTTON: number = 3
const RING_PLAIN: number = 2

const CUSTOM_ID: ProviderId = 'custom'
/** 「其他服务商」里 chips 的顺序(免费的四家不在里面;「自定义」排在最后, 不是预设) */
const OTHER_CHIPS: ProviderId[] = PROVIDER_PRESETS.filter((p: ProviderPreset): boolean => FREE_CARD_ORDER.indexOf(p.id) < 0).map((p: ProviderPreset): ProviderId => p.id)
OTHER_CHIPS.push(CUSTOM_ID)
/** 父容器宽度小于它 = 免费卡片两列换行;否则一行四张(Windows 在 600 宽的设置面板里也是一行四张;取证机 2026-12-31:阈值 700 时面板里折成两列) */
const FREE_ONE_ROW_MIN_W: number = 520
/** 免费卡片的内边距与间距 */
const FREE_CARD_PAD: number = 10
const FREE_CARD_GAP: number = 8

/** 表单的当前状态(存在 AppStorage 的这两个键里;设置面板关掉再打开, 填了一半的表单还在) */
export function setupState(): ProviderSetupState {
  const s = AppStorage.get<ProviderSetupState>('providerSetupState')
  return s ?? initialState()
}

/** 宿主派发一个表单事件(保存成功 / 向导关闭之后清表单:密钥不留在内存里的表单上) */
export function dispatchSetup(e: ProviderSetupEvent): void {
  AppStorage.setOrCreate('providerSetupState', providerSetupReducer(setupState(), e))
  AppStorage.setOrCreate('providerSetupRev', (AppStorage.get<number>('providerSetupRev') ?? 0) + 1)
}

/** 表单第一次摆出来、里面什么都没选(OKEY5;Windows SetupWizard.tsx 的 freeDefaultGiven 那个 effect, 设置页「添加模型服务」入口同理):
 *  默认选中第一张免费卡片(智谱 GLM, FREE_CARD_ORDER 的第一个), 三步直接就在眼前;已经选过的(填了一半又打开)不动。
 *  与 Windows 的一处有意不同:这边不自动把焦点交给密钥框 —— 这个平台上程序化聚焦可能把软键盘带出来盖住表单下半截
 *  (真机 2027-01-01 02:08 见过;时序相关, 时有时无)。用户点一下密钥框再粘贴:鼠标点不弹键盘(真机 02:09 验证), 触摸点按按系统规矩来。 */
export function ensureDefaultPick(): void {
  if (setupState().pickedId !== null) {
    return
  }
  dispatchSetup(evPick(FREE_CARD_ORDER[0], 'free'))
}

/** 输入框的参数(单对象参数 → 参数变化触发 @Builder 重建, 同 SettingsPage.field) */
interface SetupFieldOpts {
  label: string
  value: string
  placeholder: string
  /** 导出用 id:pv-key / pv-model / pv-name / pv-url */
  key: string
  mask: boolean
  set: (v: string) => void
  /** 失焦时(密钥框: 立刻探测) */
  blur: () => void
  /** 粘贴时(密钥框: 立刻探测) */
  paste: () => void
}

const NOOP: () => void = () => {}

/** 三步里的一行(Windows .setup-step:顶对齐、间距 16;编号在标签列那一格 = 64 宽、靠右、body 字、中等字重、行高 28、次级文字色;
 *  正文占满剩下的宽、纵向排、间距 4 → 与别的行的输入框左缘(80)对齐。内容用 @Builder 给; 写法照 components/GroupCell.ets 的 @BuilderParam) */
@Component
struct StepRow {
  @BuilderParam content: () => void = this.empty
  num: string = ''
  @StorageProp('themeRev') themeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  @Builder
  empty() {
  }

  build() {
    Row({ space: 16 }) {
      Text(this.num)
        .fontSize(Metrics.fontBody)
        .fontWeight(FontWeight.Medium)
        .lineHeight(Metrics.controlH)
        .fontColor(this.tc(Th.c.label2))
        .textAlign(TextAlign.End)
        .width(64)
      Column({ space: 4 }) {
        this.content()
      }
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .alignItems(VerticalAlign.Top)
  }
}

@Component
export struct ProviderSetup {
  @Prop locale: string = 'zh'
  /** 向导里的紧凑布局(分组底、圆角) */
  @Prop compact: boolean = false
  /** 传了 = 组件自己画「保存」(设置页);空 = 保存钮在外面(向导底部的「保存并继续」) */
  saveLabel: string = ''
  onSave: () => void = () => {}
  /** 输入框里的按键先交给宿主(设置页:输入框聚焦时 Esc / Ctrl+, 关面板);不传 = 输入框自己的默认行为 */
  onInputKey: (e: KeyEvent) => boolean = () => false
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('providerSetupRev') @Watch('onStateRev') setupRev: number = 0
  @State st: ProviderSetupState = initialState()
  /** 「高级」开合记在「当时选的那一家」上:换一家 = 重新按默认来(自定义默认展开) */
  @State advPicked: string = ''
  @State advOpen: boolean = false
  /** 「其他服务商」开合记在「当时选的那一家」上:换一家 = 重新按默认来(选中 chips 里的任意一家时默认展开) */
  @State otherPicked: string = ''
  @State otherOpen: boolean = false
  /** 哪个输入框 / 钮有焦点(聚焦描边与焦点环) */
  @State focused: string = ''
  /** 键盘挪过的 chip 才画焦点环(鼠标点的照 Windows 不画) */
  @State chipKb: boolean = false
  @State pressedChip: string = ''
  @State hoverChip: string = ''
  @State hoverFree: string = ''
  @State pressedFree: string = ''
  /** 免费卡片此刻排得下一行四张吗(父容器宽度 ≥ 700);排不下 = 两列换行 */
  @State freeOneRow: boolean = false
  @State hoverLink: boolean = false
  @State hoverOther: boolean = false
  @State hoverModel: boolean = false
  @State pressedModel: boolean = false
  @State hoverSummary: boolean = false
  @State hoverSave: boolean = false
  /** 模型下拉(画在 Index 根层):开合双向共用;位置 / 高度上限 / 条目在打开的那一刻写进 AppStorage */
  @StorageLink('pvMenuOpen') menuOpen: boolean = false
  @StorageProp('menuRev') @Watch('onMenuPick') menuRev: number = 0
  private debounce: number = -1
  /** onPaste 之后紧跟一次输入事件(文字这时才进输入框):粘贴已经安排了立刻探测, 那次输入不再排防抖把它挤掉 */
  private pasted: boolean = false
  private alive: boolean = true
  private wroteRev: number = 0
  private running: ProbeRun | null = null
  /** 同一组(接口地址, 密钥)在组件存活期间只探测一次;只在内存里 */
  private cache: Map<string, ProbeResult> = new Map<string, ProbeResult>()

  aboutToAppear(): void {
    // 什么都没选 = 第一次摆出来:默认选中第一张免费卡片(向导的配置页、设置页「添加模型服务」、一个服务商都没有 —— 三个入口同一个规矩)
    ensureDefaultPick()
    this.st = setupState()
    this.wroteRev = AppStorage.get<number>('providerSetupRev') ?? 0
    this.followProbe()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.clearDebounce()
    if (this.menuOpen) {
      this.menuOpen = false
    }
  }

  /** 主题取值出口(方法, 不用 getter:这台平台上 getter 冷启动即崩) */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  private T(key: string): string {
    return setupText(key, this.locale)
  }

  private picked(): string {
    return this.st.pickedId === null ? '' : this.st.pickedId
  }

  /** 选中的预设的界面名;没选 / 自定义 = 空串 */
  private pickedLabel(): string {
    const id = this.st.pickedId
    if (id === null || id === CUSTOM_ID) {
      return ''
    }
    const p = presetOf(id)
    return p !== undefined ? presetLabel(p, this.locale) : ''
  }

  private savable(): boolean {
    return providerInputOf(this.st) !== null
  }

  /** 名称框里填了内核收不下的名称;名称框空着时不算(用户还在输入,这时不出提示;Windows nameBad, KEY3) */
  private nameBad(): boolean {
    return this.st.name.trim() !== '' && !providerNameAccepted(this.st.name.trim())
  }

  /** 「高级」此刻开着吗(Windows advancedOpen) */
  private advancedOpen(): boolean {
    return this.advPicked === this.picked() ? this.advOpen : this.st.pickedId === CUSTOM_ID
  }

  /** 选中的是免费卡片吗(pickedId 在 FREE_CARD_ORDER 里, 或来路就是 'free') */
  private freePicked(): boolean {
    const id = this.st.pickedId
    if (id === null) {
      return false
    }
    return this.st.pickedVia === 'free' || FREE_CARD_ORDER.indexOf(id as PresetId) >= 0
  }

  /** 「其他服务商」此刻开着吗:用户手动开合过(且没换人)听用户的;否则选中 chips 里任意一家(含自定义)就自动展开 */
  private otherOpenNow(): boolean {
    return this.otherPicked === this.picked() ? this.otherOpen : !this.freePicked() && this.st.pickedId !== null
  }

  private toggleOther(): void {
    this.otherPicked = this.picked()
    this.otherOpen = !this.otherOpenNow()
  }

  /** 状态行:认出来了且默认模型免费 → 「已识别:…」后接「 · 默认 某模型(免费)」;其余与现在相同 */
  private statusLine(): string {
    const preset = presetOf(this.st.pickedId)
    const free = this.st.status.kind === 'ok' && isFreeModel(preset, this.st.model) ? this.st.model : ''
    return statusText(this.st.status, this.locale, free)
  }

  /** 免费卡片上的一句话(随语言);这家没有免费的说法 = 空串(freePresets() 里不会有, 这里只是让类型收口) */
  private freeNote(p: ProviderPreset): string {
    if (p.free === null) {
      return ''
    }
    return this.locale === 'en' ? p.free.freeNoteEn : p.free.freeNoteZh
  }

  /* ---- 免费卡片(OKEY5) ---- */

  private freeCardId(id: PresetId): string {
    return 'p-setup-free-' + id
  }

  /** 点一张免费卡片 = 选中它(来路 'free');焦点留在卡片上, 不抢 */
  private pickFree(id: PresetId): void {
    this.dispatch(evPick(id, 'free'))
  }

  /** 卡片上的按键:Enter / 空格 = 点一下 */
  private freeCardKey(e: KeyEvent, id: PresetId): boolean {
    if (e.type !== KeyType.Down) {
      return false
    }
    if (e.keyCode === MK.ENTER || e.keyCode === MK.SPACE) {
      this.pickFree(id)
      return true
    }
    return false
  }

  /* ---- 状态:只派发事件 ---- */

  private dispatch(e: ProviderSetupEvent): void {
    this.st = providerSetupReducer(this.st, e)
    AppStorage.setOrCreate('providerSetupState', this.st)
    this.wroteRev = (AppStorage.get<number>('providerSetupRev') ?? 0) + 1
    AppStorage.setOrCreate('providerSetupRev', this.wroteRev)
    this.followProbe()
  }

  /** 宿主改了状态(保存成功 / 向导关闭后的清表单):跟过去 */
  private onStateRev(): void {
    const rev = AppStorage.get<number>('providerSetupRev') ?? 0
    if (rev === this.wroteRev) {
      return
    }
    this.wroteRev = rev
    this.st = setupState()
    if (this.st.models.length === 0 && this.menuOpen) {
      this.menuOpen = false
    }
    this.followProbe()
  }

  /* ---- 按计划探测(Windows: 按 state.probe 的变化触发的副作用) ---- */

  /** 状态机里有探测计划、而它不是正在跑的那一个 → 开跑 */
  private followProbe(): void {
    const run = this.st.probe
    if (run === null || run === this.running) {
      return
    }
    this.runProbe(run)
  }

  /** 各目标并行;结果一次性交回状态机(它负责丢弃过期的) */
  private async runProbe(run: ProbeRun): Promise<void> {
    this.running = run
    const asks: Promise<ProbeResultFor>[] = []
    for (let i = 0; i < run.targets.length; i++) {
      asks.push(this.ask(run.targets[i], run.key))
    }
    const results: ProbeResultFor[] = await Promise.all(asks)
    this.running = null
    if (!this.alive) {
      return
    }
    this.dispatch(evProbeDone(run.key, run.pickedId, results))
  }

  private async ask(target: ProbeTarget, key: string): Promise<ProbeResultFor> {
    const cacheKey = target.baseUrl + '\n' + key
    const cached = this.cache.get(cacheKey)
    if (cached !== undefined) {
      const hit: ProbeResultFor = { id: target.id, result: cached }
      return hit
    }
    const result: ProbeResult = await probeModels(providerFetch, target.baseUrl, key)
    this.cache.set(cacheKey, result)
    const out: ProbeResultFor = { id: target.id, result: result }
    return out
  }

  /* ---- 什么时候探(Windows probeSoon / probeNow / clearDebounce) ---- */

  private clearDebounce(): void {
    if (this.debounce !== -1) {
      clearTimeout(this.debounce)
      this.debounce = -1
    }
  }

  private probeSoon(): void {
    this.clearDebounce()
    this.debounce = setTimeout(() => {
      this.debounce = -1
      this.dispatch(evProbeStart())
    }, PROBE_DEBOUNCE_MS)
  }

  /** 粘贴 / 失焦:输入事件落地之后立刻探测 */
  private probeNow(): void {
    this.clearDebounce()
    this.debounce = setTimeout(() => {
      this.debounce = -1
      this.pasted = false
      this.dispatch(evProbeStart())
    }, 0)
  }

  private onKeyChange(v: string): void {
    const before = this.st.apiKey.length
    this.dispatch(evKey(v))
    if (this.pasted) {
      return
    }
    if (v.length - before >= PROBE_MIN_KEY_LENGTH) {
      // 一次进来一大段(没有触发 onPaste 的那种粘贴):也当作粘贴
      this.pasted = true
      this.probeNow()
      return
    }
    if (v.trim().length >= PROBE_MIN_KEY_LENGTH) {
      this.probeSoon()
    } else {
      this.clearDebounce()
    }
  }

  /** 密钥框收到粘贴:立刻探测(取证机实测 2026-12-17:Ctrl+V 会触发 onPaste, 紧跟的输入事件落地后探测就发出, 不等防抖) */
  private onKeyPaste(): void {
    this.pasted = true
    this.probeNow()
  }

  private onBaseUrlChange(v: string): void {
    this.dispatch(evBaseUrl(v))
    this.probeSoon()
  }

  /* ---- 服务商 chips ---- */

  private chipLabel(id: ProviderId): string {
    const p = presetOf(id)
    return p !== undefined ? presetLabel(p, this.locale) : this.T('setupCustom')
  }

  private pickChip(id: ProviderId): void {
    this.chipKb = false
    this.dispatch(evPick(id))
    // 这个平台上鼠标点击不移焦点:点完把焦点交给它, 接着按方向键才有人接(Windows 点按钮即聚焦)
    this.focusChip(id)
  }

  private focusChip(id: ProviderId): void {
    const key = 'pv-chip-' + id
    setTimeout(() => { focusMenuNode(key) }, 30)
  }

  /** chips 上的方向键(Windows onChipsKey):→ ↓ 下一家, ← ↑ 上一家, 首尾绕回;焦点跟着走 */
  private chipKey(e: KeyEvent, id: ProviderId): boolean {
    if (e.type !== KeyType.Down) {
      return false
    }
    let dir = 0
    if (e.keyCode === MK.RIGHT || e.keyCode === MK.DOWN) {
      dir = 1
    } else if (e.keyCode === MK.LEFT || e.keyCode === MK.UP) {
      dir = -1
    }
    if (dir === 0) {
      return false
    }
    const at = OTHER_CHIPS.indexOf(id)
    const next = OTHER_CHIPS[(at + dir + OTHER_CHIPS.length) % OTHER_CHIPS.length]
    this.chipKb = true
    this.dispatch(evPick(next))
    this.focusChip(next)
    return true
  }

  /** 取密钥的页面:只认预设表里的 id, 地址从表里取(不收外界传来的地址);系统浏览器打开 */
  private openKeyPage(): void {
    const url = keyPageFor(this.picked())
    const c = WinEnv.ctx
    if (url !== null && c !== null) {
      c.openLink(url).catch((e: object) => console.warn('openLink: ' + JSON.stringify(e)))
    }
  }

  /* ---- 模型下拉(画在 Index 根层) ---- */

  private openModelMenu(keyboard: boolean): void {
    if (this.st.models.length === 0 || this.menuOpen) {
      return
    }
    const a = TipAnchor.byId('pv-model')
    const root = TipAnchor.byId('p-root')
    if (a === null || root === null) {
      return
    }
    const r = toRootOffset(a, root)
    const natural = modelMenuHeight(this.st.models.length)
    const p = placeModelMenu(r.x, r.y, r.y + r.h, MODEL_MENU_W, natural, root.w, root.h)
    const box: ModelMenuBox = new ModelMenuBox()
    box.left = p.left
    box.top = p.top
    box.maxH = p.maxH
    box.naturalH = natural
    box.startAtFirst = keyboard
    AppStorage.setOrCreate('pvMenuBox', box)
    AppStorage.setOrCreate('pvMenuItems', this.modelItems())
    AppStorage.setOrCreate('pvMenuRev', (AppStorage.get<number>('pvMenuRev') ?? 0) + 1)
    this.menuOpen = true
  }

  private modelItems(): MenuItem[] {
    const current = this.st.model
    return this.st.models.map((m: string): MenuItem => {
      const it = new MenuItem()
      it.id = m
      it.label = m
      it.checked = m === current
      return it
    })
  }

  /** 菜单里选了一项(AppMenu 先写 pvMenuPick 再把 menuRev 加一;只认自己开着的那一次)。先关再执行 */
  private onMenuPick(): void {
    if (!this.menuOpen) {
      return
    }
    this.menuOpen = false
    const id = AppStorage.get<string>('pvMenuPick') ?? ''
    if (id !== '') {
      this.dispatch(evModel(id))
    }
  }

  /** 模型钮上的按键(Windows useMenuTrigger.onKeyDown:↓ ↑ 打开并高亮第一行;Enter / 空格 = 点一下) */
  private popupKey(e: KeyEvent): boolean {
    if (e.type !== KeyType.Down) {
      return false
    }
    if (e.keyCode === MK.DOWN || e.keyCode === MK.UP) {
      this.openModelMenu(true)
      return true
    }
    if (e.keyCode === MK.ENTER || e.keyCode === MK.SPACE) {
      this.openModelMenu(true)
      return true
    }
    return false
  }

  /* ---- 高级 / 保存 / 输入框里的按键 ---- */

  private toggleAdvanced(): void {
    this.advPicked = this.picked()
    this.advOpen = !this.advancedOpen()
  }

  /** 保存(表单提交):还不能保存时什么都不做(Windows onSubmit) */
  private submit(): void {
    if (this.savable()) {
      this.onSave()
    }
  }

  private saveKey(e: KeyEvent): boolean {
    if (e.type === KeyType.Down && (e.keyCode === MK.ENTER || e.keyCode === MK.SPACE)) {
      this.submit()
      return true
    }
    return false
  }

  /** 输入框里的按键交给宿主(设置页:输入框聚焦时 Esc / Ctrl+, 关面板;这个平台上输入框聚焦时按键不往祖先冒泡, 所以要自己接) */
  private inputKey(e: KeyEvent): boolean {
    return this.onInputKey(e)
  }

  /* ================= 渲染 ================= */

  /** 输入框(Windows .text-field, app.css L133-134:高 28 · 内边距 0 8 · 0.5px border 描边 · 圆角 6 · 白底;
   *  :focus = 强调色描边 + 3px accent-fill 光环)。密钥框是密码框, 没有显示明文的钮。 */
  @Builder
  field(o: SetupFieldOpts) {
    TextInput({ text: o.value, placeholder: o.placeholder })
      .id(o.key)
      .type(o.mask ? InputType.Password : InputType.Normal)
      .showPasswordIcon(false)
      .fontSize(Metrics.fontBody)
      .lineHeight(Metrics.bodyLH)
      .fontColor(this.tc(Th.c.label))
      .caretColor(this.tc(Th.c.accent))
      .placeholderColor(this.tc(Th.c.label3))
      .placeholderFont({ size: Metrics.fontCallout })
      .height(Metrics.inputH)
      .layoutWeight(1)
      .backgroundColor(this.tc(Th.c.bgElevated))
      .border({ width: 1, color: this.tc(this.focused === o.key ? Th.c.accent : Th.c.stroke) })
      .borderRadius(Metrics.radiusSm)
      .shadow(this.focused === o.key
        ? { radius: RING_BUTTON, color: this.tc(Th.c.accentFill), offsetX: 0, offsetY: 0 }
        : { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 })
      .padding({ top: 0, bottom: 0, left: 8, right: 8 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉)
      .onFocus(() => { this.focused = o.key })
      .onBlur(() => {
        if (this.focused === o.key) {
          this.focused = ''
        }
        o.blur()
      })
      .onChange((v: string) => o.set(v))
      .onSubmit(() => this.submit())
      .onPaste(() => o.paste())
      .onKeyEvent((e: KeyEvent): boolean => { return this.onInputKey(e) })
  }

  /** 密钥框(Windows 的 keyInput:整个组件里只有这一个密码框, 没有显示明文的钮)。
   *  免费三步的第 ② 步与「其他服务商」里渲染的都是这一个;外面套一层 Row 让它占满宽(写法同 fieldRow) */
  @Builder
  keyField() {
    Row({ space: 0 }) {
      this.field({
        label: this.T('setupApiKey'), value: this.st.apiKey, placeholder: this.T('setupKeyPh'), key: 'pv-key', mask: true,
        set: (v: string): void => { this.onKeyChange(v) },
        blur: (): void => { this.probeNow() },
        paste: (): void => { this.onKeyPaste() }
      })
    }
    .width('100%')
  }

  /** 一行(Windows .setup-row:标签 64 + 间距 16 + 输入框;垂直居中) */
  @Builder
  fieldRow(o: SetupFieldOpts) {
    Row({ space: 16 }) {
      Text(o.label)
        .fontSize(Metrics.fontBody)
        .lineHeight(Metrics.bodyLH)
        .fontColor(this.tc(Th.c.label))
        .width(64)
      this.field(o)
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  /** 「免费开始」的一张卡片(Windows .free-card):服务商名 + 右上角「免费」徽标 + 一句话;
   *  选中态用 chip 的同一套 ring / fill;可聚焦, Enter / 空格选中。 */
  @Builder
  freeCard(p: ProviderPreset) {
    Column({ space: 6 }) {
      // Windows .setup-free-name:服务商名(body 字、中等字重、不折行)+ 间距 4 +「免费」徽标
      Row({ space: 4 }) {
        Text(presetLabel(p, this.locale))
          .fontSize(Metrics.fontBody)
          .lineHeight(Metrics.bodyLH)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.tc(this.st.pickedId === p.id ? Th.c.accentText : Th.c.label))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          // 这个平台的字比 Windows 的 Inter 宽:「OpenRouter」在 134 宽的卡片里放不下(取证机 2026-12-31 实测被截成「OpenRou…」);
          // 放不下时字号收到最小 11, 不截断(只在放不下的那一张上生效, 其余照旧 13)
          .minFontSize(Metrics.fontSubhead)
          .maxFontSize(Metrics.fontBody)
          .layoutWeight(1)
        // 「免费」徽标(Windows .setup-free-badge:18 高 · 内边距 0 6 · 全圆角 · accent-fill 的底 + 强调色文字, 选中时底换成 bg-elevated;subheadline 11 字、中等字重)
        Text(this.T('setupFreeBadge'))
          .fontSize(Metrics.fontSubhead)
          .lineHeight(Metrics.subheadLH)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.tc(Th.c.accentText))
          .height(18)
          .padding({ left: 6, right: 6 })
          .borderRadius(999)
          .linearGradient(Th.solid(this.tc(this.st.pickedId === p.id ? Th.c.bgElevated : Th.c.accentFill)))
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
      Text(this.freeNote(p))
        .fontSize(Metrics.fontCallout)
        .lineHeight(Metrics.fontCallout * 1.6)   // Windows .setup-free-note line-height 1.6(POL1a)
        .fontColor(this.tc(Th.c.label2))
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding(FREE_CARD_PAD)
    .borderRadius(Metrics.radiusMd)
    .linearGradient(Th.solid(this.tc(chipFill(this.st.pickedId === p.id, this.hoverFree === p.id, Th.isDark, this.compact))))
    .border({ width: 1, color: this.tc(chipRing(this.st.pickedId === p.id, this.pressedFree === p.id, Th.isDark, this.compact)) })
    .focusable(true)
    .focusBox({
      margin: LengthMetrics.vp(RING_PLAIN),
      strokeWidth: LengthMetrics.vp(this.focused === this.freeCardId(p.id) ? RING_PLAIN : 0),
      strokeColor: ColorMetrics.resourceColor(this.tc(Th.c.accent))
    })
    .id(this.freeCardId(p.id))
    .onHover((h: boolean) => { this.hoverFree = h ? p.id : '' })
    .onTouch((e: TouchEvent) => {
      if (e.type === TouchType.Down) {
        this.pressedFree = p.id
      } else if (e.type === TouchType.Up || e.type === TouchType.Cancel) {
        this.pressedFree = ''
      }
    })
    .onFocus(() => { this.focused = this.freeCardId(p.id) })
    .onBlur(() => { if (this.focused === this.freeCardId(p.id)) { this.focused = '' } })
    .onClick(() => this.pickFree(p.id))
    .onKeyEvent((e: KeyEvent): boolean => { return this.freeCardKey(e, p.id) })
  }

  /** 保存钮(设置页;向导里 saveLabel 为空 = 保存钮在外面)。三步的 ③ 与底部共用同一个 */
  @Builder
  saveButton() {
    Text(this.saveLabel)
      .fontSize(Metrics.fontBody)
      .fontWeight(FontWeight.Medium)
      // 不能保存 = 与禁用的描边钮同一个样子(Windows .btn.primary:disabled):去掉强调色底, 白底 + 描边 + 小投影 —— 蓝底降透明度看着仍像能点(POL1b)
      .fontColor(this.tc(this.savable() ? Th.c.onAccent : Th.c.label))
      .height(Metrics.controlH)
      .padding({ left: 12, right: 12 })
      .borderRadius(Metrics.radiusMd)
      .linearGradient(Th.solid(this.tc(this.savable() ? (this.hoverSave ? Th.c.accentHover : Th.c.accent) : Th.c.bgElevated)))
      .border({ width: this.savable() ? 0 : 1, color: this.tc(Th.c.stroke) })
      .shadow((this.savable() ? { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 } : { radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY }) as ShadowOptions)
      .outline({ width: RING_BUTTON, color: this.focused === 'pv-save' ? this.tc(Th.c.accentFill) : Color.Transparent })
      .focusable(this.savable())   // 禁用的钮不吃键盘焦点(Windows disabled)
      .id('pv-save')
      .onHover((h: boolean) => { this.hoverSave = h })
      .onFocus(() => { this.focused = 'pv-save' })
      .onBlur(() => { if (this.focused === 'pv-save') { this.focused = '' } })
      .onClick(() => this.submit())
      .onKeyEvent((e: KeyEvent): boolean => { return this.saveKey(e) })
  }

  /** 三步里第 ① 步的内容:链接式按钮「去官网拿密钥」(系统浏览器打开这家的密钥页) */
  @Builder
  step1Content() {
    Row({ space: 4 }) {
      Text(this.T('setupStep1'))
        .fontSize(Metrics.fontBody)
        .lineHeight(Metrics.controlH)
        .fontColor(this.tc(Th.c.accentText))
        .decoration({ type: this.hoverLink ? TextDecorationType.Underline : TextDecorationType.None })
      LucideIcon({ name: 'external-link', side: 12, color: this.tc(Th.c.label2) })
    }
    .padding({ top: 0, bottom: 0 })
    .borderRadius(Metrics.radiusSm - 2)
    .alignSelf(ItemAlign.Start)
    .focusable(true)
    .focusBox({
      margin: LengthMetrics.vp(RING_PLAIN),
      strokeWidth: LengthMetrics.vp(this.focused === 'p-setup-step1' ? RING_PLAIN : 0),
      strokeColor: ColorMetrics.resourceColor(this.tc(Th.c.accent))
    })
    .id('p-setup-step1')
    .onHover((h: boolean) => { this.hoverLink = h })
    .onFocus(() => { this.focused = 'p-setup-step1' })
    .onBlur(() => { if (this.focused === 'p-setup-step1') { this.focused = '' } })
    .onClick(() => this.openKeyPage())
  }

  /** 第 ② 步(Windows .setup-step-body:间距 4):一句话(.setup-step-text:body 字、行高 28)+ 密钥框(唯一的必填项, 就是 keyField) */
  @Builder
  step2Content() {
    Column({ space: 4 }) {
      Text(this.T('setupStep2'))
        .fontSize(Metrics.fontBody)
        .lineHeight(Metrics.controlH)
        .fontColor(this.tc(Th.c.label))
      this.keyField()
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  /** 第 ③ 步:保存钮;向导里保存钮在底部「保存并继续」, 这一行只写一句指路 */
  @Builder
  step3Content() {
    if (this.saveLabel !== '') {
      this.saveButton()
    } else {
      // 向导里:保存钮在外面(底部「保存并继续」), 这一行只写一句
      Text(this.T('setupStep3Wizard'))
        .fontSize(Metrics.fontCallout)
        .lineHeight(Metrics.calloutLH)
        .fontColor(this.tc(Th.c.label2))
        .id('p-setup-step3')
    }
  }

  /** 模型的控件:认出来了 = 下拉(Windows PopupButton / .pop-up:28 高 · 内边距 0 8 0 12 · 间距 4 · 圆角 8);否则 = 文本框 */
  @Builder
  modelControl() {
    if (this.st.models.length > 0) {
      Row({ space: 4 }) {
        Text(this.st.model)
          .fontSize(Metrics.fontBody)
          .lineHeight(Metrics.bodyLH)
          .fontColor(this.tc(Th.c.label))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        LucideIcon({ name: 'chevrons-up-down', side: 12, color: this.tc(Th.c.label2) })
      }
      .height(Metrics.controlH)
      .padding({ left: 12, right: 8 })
      .borderRadius(Metrics.radiusMd)
      .border({ width: 1, color: this.tc(this.focused === 'pv-model' ? Th.c.accent : Th.c.stroke) })
      .backgroundColor(this.tc(popupFill(this.hoverModel, this.pressedModel, Th.isDark)))   // 平时 bg-elevated · 悬停 fill-secondary · 按下 fill-primary(.pop-up:hover / :active 的 inset 浅染)
      .shadow({ radius: Th.shadow('sm').radius, color: Th.shadow('sm').color, offsetX: 0, offsetY: Th.shadow('sm').offsetY } as ShadowOptions)
      .opacity(this.themeRev >= 0 ? 1 : 1)   // 主题依赖(投影随主题变 → themeRev 变 → 重绘)
      .outline({ width: RING_BUTTON, color: this.focused === 'pv-model' ? this.tc(Th.c.accentFill) : Color.Transparent })
      .layoutWeight(1)
      .focusable(true)
      .id('pv-model')
      // 悬停 600ms 出「模型」小提示(Windows PopupButton 外面总包着一层 <Tip label=ariaLabel>);点开菜单时收起
      .onHover((h: boolean) => { this.hoverModel = h; tipHover('pv-model', this.T('setupModel'), h) })
      .onTouch((e: TouchEvent) => {
        if (e.type === TouchType.Down) {
          this.pressedModel = true
        } else if (e.type === TouchType.Up || e.type === TouchType.Cancel) {
          this.pressedModel = false
        }
      })
      .onFocus(() => { this.focused = 'pv-model' })
      .onBlur(() => { if (this.focused === 'pv-model') { this.focused = '' } })
      .onClick(() => { tipHide(); this.openModelMenu(false) })
      .onKeyEvent((e: KeyEvent): boolean => { return this.popupKey(e) })
    } else {
      this.field({
        label: this.T('setupModel'), value: this.st.model, placeholder: this.T('setupModelPh'), key: 'pv-model', mask: false,
        set: (v: string): void => { this.dispatch(evModel(v)) }, blur: NOOP, paste: NOOP
      })
    }
  }

  /** 模型行(Windows .setup-row:标签列 64 + 间距 16;垂直居中)—— 「其他服务商」那条路;三步里的是 tailModelRow */
  @Builder
  modelRow() {
    Row({ space: 16 }) {
      Text(this.T('setupModel'))
        .fontSize(Metrics.fontBody)
        .lineHeight(Metrics.bodyLH)
        .fontColor(this.tc(Th.c.label))
        .width(64)
      this.modelControl()
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  /** 三步尾部里的模型行(Windows .setup-model-row:标签随文字宽、间距 16;整行缩进 80, 与状态行、密钥框左缘对齐) */
  @Builder
  tailModelRow() {
    Row() {
      Row({ space: 16 }) {
        Text(this.T('setupModel'))
          .fontSize(Metrics.fontBody)
          .lineHeight(Metrics.bodyLH)
          .fontColor(this.tc(Th.c.label))
        this.modelControl()
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .padding({ left: 80 })
  }

  /** 状态行(始终占位, 高度不跳;左内边距 80 = 标签列 64 + 间距 16;空 = 15 高, 有字 = 12 × 1.5 = 18) */
  @Builder
  statusRow() {
    Row() {
      if (this.statusLine() === '') {
        Blank()
          .height(15)
      } else {
        Text(this.statusLine())
          .fontSize(Metrics.fontCallout)
          .lineHeight(Metrics.fontCallout * 1.5)
          .fontColor(this.tc(Th.c.label2))
          .wordBreak(WordBreak.BREAK_ALL)
          .layoutWeight(1)
      }
    }
    .width('100%')
    .padding({ left: 80 })
    .alignItems(VerticalAlign.Top)
    .id('pv-status')
  }

  build() {
    Column({ space: 10 }) {
      // ---- 免费开始(OKEY5):小标题 + 说明 + 四张卡片;窗口 / 父容器宽度 < 700 两列换行, 否则一行四张 ----
      Column({ space: 8 }) {
        Text(this.T('setupFreeTitle'))
          .fontSize(Metrics.fontBody)
          .fontWeight(FontWeight.Medium)
          .lineHeight(Metrics.bodyLH)
          .fontColor(this.tc(Th.c.label))
        Text(this.T('setupFreeIntro'))
          .fontSize(Metrics.fontCallout)
          .lineHeight(Metrics.calloutLH)
          .fontColor(this.tc(Th.c.label2))
        Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(FREE_CARD_GAP), cross: LengthMetrics.vp(FREE_CARD_GAP) } }) {
          ForEach(freePresets(), (p: ProviderPreset) => {
            Column() {
              this.freeCard(p)
            }
            // Windows .setup-free-cards = 四等分(两列时二等分)、间距 8:一张 = 25% − 6(三个间距摊到四张)/ 50% − 4;取证机 2026-12-31:写成 23% 时每张窄 5,「OpenRouter」被截成「OpenRo…」
            .width(this.freeOneRow ? 'calc(25% - 6vp)' : 'calc(50% - 4vp)')
          }, (p: ProviderPreset) => p.id)
        }
        .width('100%')
        .id('p-setup-free')
        .onAreaChange((oldValue: Area, newValue: Area) => {
          const w = Number(newValue.width)
          this.freeOneRow = w >= FREE_ONE_ROW_MIN_W
        })
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)

      if (this.freePicked()) {
        // ---- 三步(选中的是免费卡片;Windows .setup-steps:间距 8):1 去官网拿密钥 2 回来把密钥粘贴到这里 + 密钥框, 紧跟状态行与
        //      系统选好的模型(.setup-step-tail) 3 保存。三行各是一个 StepRow(内容用 @Builder 给, 写法照 GroupCell 的 @BuilderParam) ----
        Column({ space: 8 }) {
          StepRow({ num: '1', content: () => { this.step1Content() } })
          StepRow({ num: '2', content: () => { this.step2Content() } })
          this.statusRow()
          // 模型是系统选好的:识别出列表 / 预填了兜底之后才出现, 用户想换再换(与 Windows 同一条件)
          if (this.st.models.length > 0 || this.st.model !== '') {
            this.tailModelRow()
          }
          StepRow({ num: '3', content: () => { this.step3Content() } })
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
      }
      // ---- 「其他服务商」折叠行始终在(选了免费卡片时收起, 选了这里面的某一家时展开;与 Windows 的 <details class="setup-other"><summary> 相同:
      //      靠左、箭头在文字前、展开时转 90°、callout 字、悬停强调色) ----
      Row({ space: 2 }) {
        LucideIcon({ name: 'chevron-right', side: 12, color: this.tc(this.hoverOther ? Th.c.accentText : Th.c.label) })
          .rotate({ angle: this.otherOpenNow() ? 90 : 0 })
        Text(this.T('setupOther'))
          .fontSize(Metrics.fontCallout)
          .lineHeight(Metrics.calloutLH)
          .fontColor(this.tc(this.hoverOther ? Th.c.accentText : Th.c.label))
      }
      .padding({ top: 2, bottom: 2 })
      .borderRadius(Metrics.radiusSm - 2)
      .alignSelf(ItemAlign.Start)
      .focusable(true)
      .focusBox({
        margin: LengthMetrics.vp(RING_PLAIN),
        strokeWidth: LengthMetrics.vp(this.focused === 'p-setup-other' ? RING_PLAIN : 0),
        strokeColor: ColorMetrics.resourceColor(this.tc(Th.c.accent))
      })
      .id('p-setup-other')
      .onHover((h: boolean) => { this.hoverOther = h })
      .onFocus(() => { this.focused = 'p-setup-other' })
      .onBlur(() => { if (this.focused === 'p-setup-other') { this.focused = '' } })
      .onKeyEvent((e: KeyEvent): boolean => {
        if (e.type === KeyType.Down && (e.keyCode === MK.ENTER || e.keyCode === MK.SPACE)) {
          this.toggleOther()
          return true
        }
        return false
      })
      .onClick(() => this.toggleOther())

        // ---- 「其他服务商」的内容(Windows otherBlock:三步之后, 选没选免费卡片都在):展开 = 服务商 chips + 取密钥的链接 ----
        if (this.otherOpenNow()) {
          Row({ space: 16 }) {
            Text(this.T('setupProvider'))
              .fontSize(Metrics.fontBody)
              .lineHeight(Metrics.controlHSm)
              .fontColor(this.tc(Th.c.label))
              .width(64)
            Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(6), cross: LengthMetrics.vp(6) } }) {
              ForEach(OTHER_CHIPS, (id: ProviderId) => {
                // chip(Windows .setup-chip:胶囊 24 高 · 内边距 0 10 · 12/15):外层 1 像素 = 描边, 里层 padding 9 + 外层 1 = 10;
                //   高度 = 里层 22 + 外层 2 = 24(取证机实测教训:外层曾写成 28, 整个 chips 容器比 Windows 高 8, 下面各行跟着低 8)
                Row() {
                  Row() {
                    Text(this.chipLabel(id))
                      .fontSize(Metrics.fontCallout)
                      .lineHeight(Metrics.calloutLH)
                      .fontWeight(this.st.pickedId === id ? FontWeight.Medium : FontWeight.Regular)
                      .fontColor(this.tc(this.st.pickedId === id ? Th.c.accentText : Th.c.label))
                      .maxLines(1)
                  }
                  .height(Metrics.controlHSm)
                  .padding({ left: 9, right: 9 })
                  .borderRadius(999)
                  .justifyContent(FlexAlign.Center)
                  .linearGradient(Th.solid(this.tc(chipFill(this.st.pickedId === id, this.hoverChip === id, Th.isDark, this.compact))))
                }
                .height(Metrics.controlHSm + 2)
                .padding(1)
                .borderRadius(999)
                .linearGradient(Th.solid(this.tc(chipRing(this.st.pickedId === id, this.pressedChip === id, Th.isDark, this.compact))))
                .focusable(this.st.pickedId === id)
                // 焦点环(API 20 的 focusBox:margin / strokeWidth 是 LengthMetrics, strokeColor 是 ColorMetrics)
                .focusBox({
                  margin: LengthMetrics.vp(RING_PLAIN),
                  strokeWidth: LengthMetrics.vp(this.chipKb && this.focused === 'pv-chip-' + id ? RING_PLAIN : 0),
                  strokeColor: ColorMetrics.resourceColor(this.tc(Th.c.accent))
                })
                .id('pv-chip-' + id)
                .onHover((h: boolean) => { this.hoverChip = h ? id : '' })
                .onTouch((e: TouchEvent) => {
                  if (e.type === TouchType.Down) {
                    this.pressedChip = id
                  } else if (e.type === TouchType.Up || e.type === TouchType.Cancel) {
                    this.pressedChip = ''
                  }
                })
                .onFocus(() => { this.focused = 'pv-chip-' + id })
                .onBlur(() => { if (this.focused === 'pv-chip-' + id) { this.focused = '' } })
                .onClick(() => this.pickChip(id))
                .onKeyEvent((e: KeyEvent): boolean => { return this.chipKey(e, id) })
              }, (id: ProviderId) => id)
            }
            .layoutWeight(1)
            // 结构导出用:Windows .setup-chips role="radiogroup" aria-labelledby=「服务商」(dump 不带 a11y role, 导出侧按这个 id 给 group)
            .id('pr-group-pv-chips')
          }
          .width('100%')
          .alignItems(VerticalAlign.Top)

          // ---- 取密钥的链接(只在选了预设时出现;Windows .setup-keypage:callout · 强调色文字 · 尾部图标 12 label-secondary) ----
          if (this.pickedLabel() !== '') {
            Row({ space: 4 }) {
              Text(keyPageText(this.pickedLabel(), this.locale))
                .fontSize(Metrics.fontCallout)
                .lineHeight(Metrics.calloutLH)
                .fontColor(this.tc(Th.c.accentText))
                .decoration({ type: this.hoverLink ? TextDecorationType.Underline : TextDecorationType.None })
              LucideIcon({ name: 'external-link', side: 12, color: this.tc(Th.c.label2) })
            }
            .padding({ top: 2, bottom: 2 })
            .borderRadius(Metrics.radiusSm - 2)
            .alignSelf(ItemAlign.Start)
            .focusable(true)
            // 焦点环(写法同 chips 那处:多行)
            .focusBox({
              margin: LengthMetrics.vp(RING_PLAIN),
              strokeWidth: LengthMetrics.vp(this.focused === 'pv-key-page' ? RING_PLAIN : 0),
              strokeColor: ColorMetrics.resourceColor(this.tc(Th.c.accent))
            })
            .id('pv-key-page')
            .onHover((h: boolean) => { this.hoverLink = h })
            .onFocus(() => { this.focused = 'pv-key-page' })
            .onBlur(() => { if (this.focused === 'pv-key-page') { this.focused = '' } })
            .onClick(() => this.openKeyPage())
          }
        }

        if (!this.freePicked() && this.st.pickedId !== null) {
          // ---- API Key(密码框;没选服务商 / 选的是「其他服务商」里的某一家时在这个位置;行 = 标签 64 + 间距 16, 同 fieldRow, 输入框是 keyField) ----
          Row({ space: 16 }) {
            Text(this.T('setupApiKey'))
              .fontSize(Metrics.fontBody)
              .lineHeight(Metrics.bodyLH)
              .fontColor(this.tc(Th.c.label))
              .width(64)
            this.keyField()
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)
        }

      // ---- 模型行与状态行(免费三步里它们跟在第 ② 步后面, 见上;这里只走「其他服务商」那条路;还没选服务商时不出 —— Windows POL1a) ----
      if (!this.freePicked() && this.st.pickedId !== null) {
        this.modelRow()
        this.statusRow()
      }

      // ---- 底部(Windows .setup-foot:两列网格, 列间距 12, **垂直居中对齐**;左 =「高级」折叠块, 右 =「保存」28 高) ----
      // 行高 = 两者里高的那个, 两边各自在这行里居中:收起时「高级」19 高居中在 28 里(+4.5, Windows 高级 y405 / 保存 y401);
      // 展开时左边 = 19 + 8 + 正文, 从行顶排(正文首行相对行顶 27), 保存钮反过来在整个行高里居中(Windows 展开后保存 y433)。
      // (取证机实测教训:曾写成顶对齐 + 摘要行固定 28 高 —— 展开时正文首行相对行顶 36, 比 Windows 低 9;没有保存钮的向导里也一样)
      Row({ space: 12 }) {
        Column({ space: 0 }) {
          Row() {
            Row({ space: 2 }) {
              LucideIcon({ name: 'chevron-right', side: 12, color: this.tc(this.hoverSummary ? Th.c.accentText : Th.c.label) })
                .rotate({ angle: this.advancedOpen() ? 90 : 0 })
              Text(this.T('setupAdvanced'))
                .fontSize(Metrics.fontCallout)
                .lineHeight(Metrics.calloutLH)
                .fontColor(this.tc(this.hoverSummary ? Th.c.accentText : Th.c.label))
            }
            .padding({ top: 2, bottom: 2 })
            .borderRadius(Metrics.radiusSm - 2)
            .focusable(true)
            .focusBox({
              margin: LengthMetrics.vp(RING_PLAIN),
              strokeWidth: LengthMetrics.vp(this.focused === 'pv-advanced' ? RING_PLAIN : 0),
              strokeColor: ColorMetrics.resourceColor(this.tc(Th.c.accent))
            })
            .id('pv-advanced')
            .onHover((h: boolean) => { this.hoverSummary = h })
            .onFocus(() => { this.focused = 'pv-advanced' })
            .onBlur(() => { if (this.focused === 'pv-advanced') { this.focused = '' } })
            .onKeyEvent((e: KeyEvent): boolean => {
              if (e.type === KeyType.Down && (e.keyCode === MK.ENTER || e.keyCode === MK.SPACE)) {
                this.toggleAdvanced()
                return true
              }
              return false
            })
            .onClick(() => this.toggleAdvanced())
          }
          .width('100%')
          .height(Metrics.calloutLH + 4)
          .justifyContent(FlexAlign.Start)
          .alignItems(VerticalAlign.Center)
          if (this.advancedOpen()) {
            Column({ space: 8 }) {
              this.fieldRow({
                label: this.T('setupName'), value: this.st.name, placeholder: '', key: 'pv-name', mask: false,
                set: (v: string): void => { this.dispatch(evName(v)) }, blur: NOOP, paste: NOOP
              })
              if (this.nameBad()) {
                // 引导行(Windows .setup-field-note:与 .setup-status 同一套字,缩进 80 = 标签列 64 + 间距 16,对齐上面输入框的左缘;不是报错,不用红色)
                Text(this.T('setupNameRule'))
                  .fontSize(Metrics.fontCallout)
                  .lineHeight(Metrics.fontCallout * 1.5)
                  .fontColor(this.tc(Th.c.label2))
                  .wordBreak(WordBreak.BREAK_ALL)
                  .width('100%')
                  .padding({ left: 80 })
                  .id('pv-name-note')
              }
              this.fieldRow({
                label: this.T('setupBaseUrl'), value: this.st.baseUrl, placeholder: this.T('setupBaseUrlPh'), key: 'pv-url', mask: false,
                set: (v: string): void => { this.onBaseUrlChange(v) }, blur: NOOP, paste: NOOP
              })
            }
            .width('100%')
            .padding({ top: 8 })
            .alignItems(HorizontalAlign.Start)
          }
        }
        .layoutWeight(1)
        .alignItems(HorizontalAlign.Start)
        // 免费选中时保存钮在三步的 ③ 那一行, 这里不再放
        if (this.saveLabel !== '' && !this.freePicked()) {
          this.saveButton()
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .padding(this.compact ? 12 : { left: 12, right: 12, top: 8, bottom: 8 })
    .borderRadius(this.compact ? Metrics.radiusCard : 0)
    .backgroundColor(this.compact ? this.tc(Th.c.bgGrouped) : Color.Transparent)
    .alignItems(HorizontalAlign.Start)
    .id('pv-setup')
  }
}
