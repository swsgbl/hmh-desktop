/**
 * v7 O3-6 F2 Tooltip(Windows ui/Tooltip.tsx + ui.css L63-70 逐行对齐):
 *   - 延迟 600ms(DELAY_MS)悬停后出现; 鼠标移开 / 任意点击 / 滚动 / 失焦 → 收起
 *   - 外观: max-w 260 · padding 4 8 · 圆角 6 · 玻璃(glass-float + blur) · shadow-md · 11px(subheadline) · lh 1.35 · label 色
 *   - 定位: 锚点下方居中, offset 6; 下方放不下(超出窗底 8) → 上方; 左右夹在 [8, winW-8-w]
 *     (LOC-3K: placeTip / toRootOffset 纯函数; TipHost 先量到提示真实尺寸再定位显示, 与 tests/tip-place.ts 同构)
 *   - 单例: 全应用同一时刻只有一个 tooltip(TooltipHost); 触发方调 tipSchedule()/tipHide()
 *     (Windows 用 cloneElement 注入鼠标/焦点事件; ArkUI 无此机制 → 触发方在自己的 .onHover/.onClick 里调用)
 *   - 键盘聚焦立即出现(:focus-visible)——本平台无 focus-visible 等价物, 以 onClick 即收起近似
 */
import { componentUtils } from '@kit.ArkUI'
import { Th, Metrics, Motion } from '../theme/Theme'

const DELAY_MS = 600

/** 触发方记录的锚点(globalPosition + 尺寸; 来自组件 .onAreaChange 的 Area) */
export class TipAnchor {
  x: number = 0
  y: number = 0
  w: number = 0
  h: number = 0

  /** O3-6 实机: KaihongOS onAreaChange 的 Area.globalPosition/position 均回 0 → 改 componentUtils.getRectangleById
   *  (windowOffset = 窗口内 px 坐标; 本机 density 1 → vp)。控件打 .id() 后按 id 取锚点。 */
  static byId(id: string): TipAnchor | null {
    const r = componentUtils.getRectangleById(id)
    const t = new TipAnchor()
    t.x = Number(r.windowOffset.x)
    t.y = Number(r.windowOffset.y)
    t.w = Number(r.size.width)
    t.h = Number(r.size.height)
    if (!(t.w > 0) || !(t.h > 0)) {
      return null
    }
    return t
  }

  static from(a: Area): TipAnchor {
    const t = new TipAnchor()
    const pos = a.globalPosition
    if (pos !== undefined && pos !== null) {
      t.x = Number(pos.x)
      t.y = Number(pos.y)
    }
    t.w = Number(a.width)
    t.h = Number(a.height)
    return t
  }
}

export interface PlacedTip { left: number; top: number; below: boolean }
export const TIP_OFFSET = 6
export const TIP_MARGIN = 8
/** LOC-3K: 工具提示定位(镜像 Windows ui/Tooltip.tsx L82-85)。锚点与提示尺寸都按 TipHost 所在坐标系的 vp;与 tests/tip-place.ts 同构。 */
export function placeTip(ax: number, ay: number, aw: number, ah: number, w: number, h: number, vpW: number, vpH: number): PlacedTip {
  const below = ay + ah + TIP_OFFSET + h <= vpH - TIP_MARGIN
  const p: PlacedTip = { left: 0, top: 0, below: below }
  p.left = Math.max(TIP_MARGIN, Math.min(ax + (aw - w) / 2, vpW - TIP_MARGIN - w))
  p.top = below ? ay + ah + TIP_OFFSET : ay - TIP_OFFSET - h
  return p
}
/** LOC-3K: 锚点是「窗口内」坐标(含系统标题栏),TipHost 在 p-root 坐标系(标题栏之下)—— 减去 p-root 自己的窗口内偏移(做法同 Composer.ets toggleMenu);root 取不到时原样返回。 */
export function toRootOffset(a: TipAnchor, root: TipAnchor | null): TipAnchor {
  const t = new TipAnchor()
  t.x = a.x - (root === null ? 0 : root.x)
  t.y = a.y - (root === null ? 0 : root.y)
  t.w = a.w
  t.h = a.h
  return t
}

const MEASURE_TRIES = 10
const MEASURE_MS = 16

let tipTimer: number = -1
let tipAnchor: TipAnchor = new TipAnchor()
/** 正显示的提示条挂在哪个控件上(按 id 排的才有;Windows TooltipHost 的 anchorEl) */
let tipAnchorId: string = ''
let tipWatch: number = -1
/** 显示期间多久看一眼锚点还在不在文档里(Windows WATCH_MS) */
const WATCH_MS: number = 300

/** 锚点被卸载时不会再有 onHover(false) / 失焦(关掉设置面板、切页签):显示期间盯着它, 不在就收起 */
function tipWatchStart(id: string): void {
  tipAnchorId = id
  if (tipWatch >= 0) {
    return
  }
  tipWatch = setInterval(() => {
    if ((AppStorage.get<string>('tipText') ?? '') === '') {
      tipWatchStop()
      return
    }
    if (tipAnchorId === '') {
      return
    }
    let gone: boolean = true
    try {
      gone = TipAnchor.byId(tipAnchorId) === null
    } catch (e) {
      gone = true
    }
    if (gone) {
      tipWatchStop()
      tipHide()
    }
  }, WATCH_MS)
}

function tipWatchStop(): void {
  if (tipWatch >= 0) {
    clearInterval(tipWatch)
    tipWatch = -1
  }
}

/** 悬停进入: 600ms 后显示(Windows TooltipHost.schedule); 锚点按控件 id 取 */
export function tipScheduleId(label: string, id: string): void {
  const a = TipAnchor.byId(id)
  if (a === null) {
    return
  }
  tipSchedule(label, a, id)
}

/** 悬停进入: 600ms 后显示(Windows TooltipHost.schedule) */
export function tipSchedule(label: string, a: TipAnchor, id: string = ''): void {
  tipHide()
  if (label === '') {
    return
  }
  tipAnchor = a
  tipTimer = setTimeout(() => {
    tipTimer = -1
    AppStorage.setOrCreate('tipText', label)
    AppStorage.setOrCreate('tipX', a.x)
    AppStorage.setOrCreate('tipY', a.y)
    AppStorage.setOrCreate('tipW', a.w)
    AppStorage.setOrCreate('tipH', a.h)
    AppStorage.setOrCreate('tipRev', (AppStorage.get<number>('tipRev') ?? 0) + 1)
    tipWatchStart(id)
  }, DELAY_MS)
}

/** 立即显示(键盘聚焦路径) */
export function tipShowNow(label: string, a: TipAnchor, id: string = ''): void {
  if (tipTimer >= 0) {
    clearTimeout(tipTimer)
    tipTimer = -1
  }
  if (label === '') {
    return
  }
  tipAnchor = a
  AppStorage.setOrCreate('tipText', label)
  tipWatchStart(id)
  AppStorage.setOrCreate('tipX', a.x)
  AppStorage.setOrCreate('tipY', a.y)
  AppStorage.setOrCreate('tipW', a.w)
  AppStorage.setOrCreate('tipH', a.h)
  AppStorage.setOrCreate('tipRev', (AppStorage.get<number>('tipRev') ?? 0) + 1)
}

/** 收起(移开 / 点击 / 滚动 / 失焦 / 缩放) */
export function tipHide(): void {
  tipWatchStop()
  if (tipTimer >= 0) {
    clearTimeout(tipTimer)
    tipTimer = -1
  }
  if ((AppStorage.get<string>('tipText') ?? '') !== '') {
    AppStorage.setOrCreate('tipText', '')
    AppStorage.setOrCreate('tipRev', (AppStorage.get<number>('tipRev') ?? 0) + 1)
  }
}

/** LOC-3Ta: 触发方的 .onHover 里调 —— 进: 600ms 后显示(锚点按 id 取); 出: 收起。label 为空 = 不显示(Windows <Tip disabled>)。 */
export function tipHover(id: string, label: string, hover: boolean): void {
  if (hover && label !== '') {
    tipScheduleId(label, id)
    return
  }
  tipHide()
}

@Component
export struct TipHost {
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('transRev') transRev: number = 0
  @StorageProp('winW') winW: number = 1280
  @StorageProp('winH') winH: number = 800
  @StorageProp('tipRev') @Watch('onRev') tipRev: number = 0
  @State text: string = ''
  @State left: number = 0
  @State top: number = 0
  @State selfW: number = 0
  @State selfH: number = 0
  @State ready: boolean = false
  private tries: number = 0
  private ax: number = 0
  private ay: number = 0
  private aw: number = 0
  private ah: number = 0
  private vpW: number = 0   // LOC-3K: 定位视口(p-root 尺寸; 取不到时 = winW)
  private vpH: number = 0

  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  private onRev(): void {
    const t = AppStorage.get<string>('tipText') ?? ''
    this.text = t
    if (t === '') {
      return
    }
    const a = new TipAnchor()
    a.x = AppStorage.get<number>('tipX') ?? 0
    a.y = AppStorage.get<number>('tipY') ?? 0
    a.w = AppStorage.get<number>('tipW') ?? 0
    a.h = AppStorage.get<number>('tipH') ?? 0
    // LOC-3K: 锚点是窗口内坐标(含系统标题栏), TipHost 在 p-root 坐标系 → 换算后再定位。
    //  视口 = p-root 自己的尺寸(本机演示态 1160x696): AppStorage 里没人写 winW / winH, @StorageProp 一直是默认 1280x800,
    //  拿它夹右缘「更多」钮的提示会伸出窗口被裁 → root 取不到时才回落到 winW / winH。
    const root = TipAnchor.byId('p-root')
    const r = toRootOffset(a, root)
    this.ax = r.x
    this.ay = r.y
    this.aw = r.w
    this.ah = r.h
    this.vpW = root === null ? this.winW : root.w
    this.vpH = root === null ? this.winH : root.h
    // LOC-3K: 先量后显 —— 提示还没量到尺寸前透明地停在 (0, 0), 量到真实宽度再定位
    this.selfW = 0
    this.selfH = 0
    this.left = 0
    this.top = 0
    this.ready = false
    this.tries = 0
    setTimeout(() => { this.measure() }, MEASURE_MS)
  }

  /** LOC-3K: 这台机器上 onAreaChange 给的尺寸不可用(重算从没生效)→ 改 componentUtils.getRectangleById 量 'tip-text';
   *  量不到就隔 MEASURE_MS 再试, 最多 MEASURE_TRIES 次, 兜底按 0 尺寸定位也显示(量不到不能把提示吞掉)。 */
  private measure(): void {
    if (this.text === '') {
      return
    }
    const r = componentUtils.getRectangleById('tip-text')
    const w = Number(r.size.width)
    const h = Number(r.size.height)
    if (w > 0 && h > 0) {
      this.selfW = w
      this.selfH = h
      this.show()
      return
    }
    this.tries = this.tries + 1
    if (this.tries >= MEASURE_TRIES) {
      this.show()
      return
    }
    setTimeout(() => { this.measure() }, MEASURE_MS)
  }

  /** LOC-3K: 按量到的提示尺寸定位(下方 6px 居中; 放不下翻到上方; 左右夹进窗口边 8), 然后才显示 */
  private show(): void {
    const p = placeTip(this.ax, this.ay, this.aw, this.ah, this.selfW, this.selfH, this.vpW, this.vpH)
    this.left = p.left
    this.top = p.top
    this.ready = true
  }

  build() {
    if (this.text !== '') {
      Text(this.text)
        .fontSize(Metrics.fontSubhead)
        .fontColor(this.tc(Th.c.label))
        .lineHeight(15)   // 11 × 1.35 ≈ 14.85
        .maxLines(3)
        .padding({ top: 4, left: 8, bottom: 4, right: 8 })
        .constraintSize({ maxWidth: 260 })
        .backgroundColor(this.tc(Th.glass()))
        .backdropBlur(24)
        .borderRadius(Metrics.radiusSm)
        .border({ width: 0.5, color: this.tc(Th.c.glassStroke) })   // FIX-41: 令牌, 值不变
        .shadow({ radius: 20, color: '#14000000', offsetY: 8 })
        .id('tip-text')   // LOC-3K: measure() 用 componentUtils.getRectangleById('tip-text') 量提示的真实尺寸
        // O2-e: 主题 / 降低透明度依赖(值恒 1, 只为让 build 读到 themeRev / transRev)。ArkUI 同一属性连写是后一次覆盖前一次,
        // 这两行必须排在 ready 那行之前 —— 排在后面会把实际透明度盖成恒 1, 量尺寸那几帧就在 (0, 0) 露出来
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .opacity(this.transRev >= 0 ? 1 : 1)
        // LOC-3K: 先量后显 —— 量尺寸的那几帧透明(停在 (0, 0)), 量到才淡入(Windows .tooltip hmh-fade-in); 必须是最后一个 opacity
        .opacity(this.ready ? 1 : 0)
        .animation({ duration: Th.dur(Motion.fast), curve: Motion.ease })
        // 位置写在 .animation() 之后 → 不参与动画(否则会从 (0, 0) 滑过来)
        .position({ x: this.left, y: this.top })
        .hitTestBehavior(HitTestMode.None)   // Windows .tooltip pointer-events: none, 提示不挡鼠标
        .transition(TransitionEffect.OPACITY.animation({ duration: Th.dur(Motion.fast), curve: Motion.ease }))   // 收起时淡出(原有行为不变)
    }
  }
}
