/**
 * v7 O3-6 F3 Toast 栈(Windows ui/Toast.tsx + ui.css L72-94 逐行对齐):
 *   - 位置: 顶部居中, top = 工具栏高 52 + 8(Windows .toast-stack top calc(toolbar-h + 8px)); column 居中 gap 8
 *   - 胶囊: min-h 32 · max-w min(560, 80% 窗宽) · padding 0 6 0 14 · 圆角 full · 玻璃(glass-float + blur) · shadow-md
 *     · body 13 · 进场 translate y -8→0 + 淡入 200ms ease-out; 离场 淡出 + y -6 120ms
 *   - 图标: info → info(次要色) / success → check(greenText) / warning → triangle-alert(orangeText) / error → circle-alert(redText)
 *   - 可选动作钮: min-h 22 · padding 0 10 · 圆角 full · medium · accentText; 点击 = 动作 + 立即消失
 *   - 时序: 默认 4000ms(durationMs 可覆盖); 悬停暂停, 离开重新计满 4s(Windows Toast.tsx L68 onMouseLeave → arm(id, durationMs)); 最多 3 个(新的顶掉最旧的)
 *   - 单例: AppStorage 信号 toastReq(JSON 字符串) + toastRev; Index 在 Stack 顶层放 ToastStack()
 */
import { Th, Metrics, Motion } from '../theme/Theme'
import { LucideIcon } from './LucideIcon'

export class ToastItem {
  id: number = 0
  text: string = ''
  kind: string = 'info'      // info | success | warning | error
  action: string = ''        // 动作钮文案('' = 无)
  actionReq: string = ''     // 点击动作钮时发布的 AppStorage 信号名(值 = 'toast-action')
  actionArg: string = ''     // LOC-F3u: 点动作钮时写进信号键的值('' = 写 'toast-action');审批提示条带那个会话的 id
  durationMs: number = 4000
  leaving: boolean = false
}

const MAX_VISIBLE = 3
const LEAVE_MS = 140

/** 发布一个 Toast(任意组件可调; 文案经 AppStorage 传递, 与旧 toastText/toastRev 信号兼容) */
export function toast(text: string, kind: string = 'info', durationMs: number = 4000, action: string = '', actionReq: string = '', actionArg: string = ''): void {
  const it = new ToastItem()
  it.text = text
  it.kind = kind
  it.durationMs = durationMs
  it.action = action
  it.actionReq = actionReq
  it.actionArg = actionArg
  AppStorage.setOrCreate('toastReq', JSON.stringify(it))
  AppStorage.setOrCreate('toastRev', (AppStorage.get<number>('toastRev') ?? 0) + 1)
}

@Component
export struct ToastStack {
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('transRev') transRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @StorageProp('winW') winW: number = 1280
  @StorageProp('toastRev') @Watch('onRev') toastRev: number = 0
  @State items: ToastItem[] = []
  @State hoverId: number = -1
  private seq: number = 0
  private timers: number[] = []     // 下标 = id(稀疏)

  aboutToDisappear(): void {
    for (let i = 0; i < this.timers.length; i++) {
      const t = this.timers[i]
      if (t !== undefined && t >= 0) {
        clearTimeout(t)
      }
    }
  }

  private onRev(): void {
    // 兼容旧信号: toastText 非空且 toastReq 缺失 → info 4s
    let it: ToastItem | null = null
    const raw = AppStorage.get<string>('toastReq') ?? ''
    if (raw !== '') {
      try {
        const o = JSON.parse(raw) as Record<string, Object>
        const n = new ToastItem()
        const tx = o['text']
        const kd = o['kind']
        const du = o['durationMs']
        const ac = o['action']
        const aq = o['actionReq']
        if (typeof tx === 'string') {
          n.text = tx as string
        }
        if (typeof kd === 'string') {
          n.kind = kd as string
        }
        if (typeof du === 'number') {
          n.durationMs = du as number
        }
        if (typeof ac === 'string') {
          n.action = ac as string
        }
        if (typeof aq === 'string') {
          n.actionReq = aq as string
        }
        const aa = o['actionArg']
        if (typeof aa === 'string') {
          n.actionArg = aa as string
        }
        it = n
      } catch (e) {
        it = null
      }
    }
    if (it === null) {
      const t = AppStorage.get<string>('toastText') ?? ''
      if (t === '') {
        return
      }
      it = new ToastItem()
      it.text = t
    }
    this.seq = this.seq + 1
    const item = it as ToastItem
    item.id = this.seq
    // 最多 3 个: 保留最近 2 个 + 新的(Windows prev.slice(-(MAX_VISIBLE-1)))
    const keep = this.items.slice(-(MAX_VISIBLE - 1))
    this.items = keep.concat([item])
    this.arm(item.id, item.durationMs)
  }

  private arm(id: number, ms: number): void {
    this.pause(id)
    this.timers[id] = setTimeout(() => { this.dismiss(id) }, ms)
  }

  private pause(id: number): void {
    const t = this.timers[id]
    if (t !== undefined && t >= 0) {
      clearTimeout(t)
      this.timers[id] = -1
    }
  }

  private find(id: number): ToastItem | null {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].id === id) {
        return this.items[i]
      }
    }
    return null
  }

  private dismiss(id: number): void {
    const t = this.timers[id]
    if (t !== undefined && t >= 0) {
      clearTimeout(t)
      this.timers[id] = -1
    }
    const it = this.find(id)
    if (it === null || it.leaving) {
      return
    }
    it.leaving = true
    this.items = this.items.slice()
    setTimeout(() => {
      this.items = this.items.filter((x: ToastItem) => x.id !== id)
    }, LEAVE_MS)
  }

  private onEnter(id: number): void {
    this.hoverId = id
    this.pause(id)
  }

  /** FIX-6: 悬停离开 → 重新计满时长(Windows Toast.tsx L68 onMouseLeave → arm(id, durationMs)), 不续算剩余 */
  private onLeave(id: number): void {
    this.hoverId = -1
    const it = this.find(id)
    if (it === null || it.leaving) {
      return
    }
    this.arm(id, it.durationMs)
  }

  private fireAction(it: ToastItem): void {
    if (it.actionReq !== '') {
      AppStorage.setOrCreate(it.actionReq, it.actionArg !== '' ? it.actionArg : 'toast-action')
    }
    this.dismiss(it.id)
  }

  private iconColor(kind: string): string {
    if (kind === 'success') {
      return this.tc(Th.c.greenText)
    }
    if (kind === 'warning') {
      return this.tc(Th.c.orangeText)
    }
    if (kind === 'error') {
      return this.tc(Th.c.redText)
    }
    return this.tc(Th.c.label2)
  }

  private iconName(kind: string): string {
    if (kind === 'success') {
      return 'check'
    }
    if (kind === 'warning') {
      return 'triangle-alert'
    }
    if (kind === 'error') {
      return 'circle-alert'
    }
    return 'info'
  }

  build() {
    Column({ space: 8 }) {
      ForEach(this.items, (it: ToastItem) => {
        Row({ space: 8 }) {
          LucideIcon({ name: this.iconName(it.kind), side: 16, color: this.iconColor(it.kind) })   // LOC-F3h:Windows ui/Toast.tsx L69 默认 16、描边 1.75
          Text(it.text)
            .fontSize(Metrics.fontBody)
            .fontColor(this.tc(Th.c.label))
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .flexShrink(1)
          if (it.action !== '') {
            Text(it.action)
              .fontSize(Metrics.fontCallout)
              .fontWeight(500)
              .fontColor(this.tc(Th.c.accentText))
              .height(22)
              .padding({ left: 10, right: 10 })
              .borderRadius(Metrics.radiusFull)
              .linearGradient(Th.solid(this.hoverId === it.id ? this.tc(Th.c.accentFill) : Color.Transparent))
              .flexShrink(0)
              .onClick(() => this.fireAction(it))
          }
        }
        .constraintSize({ minHeight: 32, maxWidth: Math.min(560, this.winW * 0.8) })
        .padding({ left: 14, right: 6 })
        .alignItems(VerticalAlign.Center)
        .backgroundColor(this.tc(Th.glass()))
        .backdropBlur(24)
        .borderRadius(Metrics.radiusFull)
        .border({ width: 0.5, color: this.tc(Th.c.glassStroke) })   // FIX-41: 令牌, 值不变
        .shadow({ radius: 20, color: '#14000000', offsetY: 8 })
        // 离场: 淡出, 120ms(Windows .toast.leaving animation toast-out fast)——隐式动画(opacity 由 leaving 驱动)
        .opacity(it.leaving ? 0 : 1)
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .opacity(this.transRev >= 0 ? 1 : 1)
        .animation({ duration: Th.dur(Motion.fast), curve: Motion.ease })
        .onHover((h: boolean) => {
          if (h) {
            this.onEnter(it.id)
          } else {
            this.onLeave(it.id)
          }
        })
        // 进场: 淡入 + y -8→0, 200ms ease-out(Windows @keyframes hmh-toast-in base)
        .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: -8 }))
          .animation({ duration: Th.dur(Motion.base), curve: Motion.easeOut }))
      }, (it: ToastItem) => it.id.toString())
    }
    .width('100%')
    .alignItems(HorizontalAlign.Center)
    .hitTestBehavior(HitTestMode.Transparent)
    .id('p-toast')   // O3-13 parity: Toast 栈
  }
}
