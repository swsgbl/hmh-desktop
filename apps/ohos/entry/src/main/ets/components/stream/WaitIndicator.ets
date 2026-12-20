/**
 * 助手占位(LOC-F3b;Windows WFB1 components/stream/WaitIndicator.tsx + stream.css .turn.wait / .wait-dots / .wait-text):
 * 发送后立刻出现在会话流末尾,直到第一段正文 / 思考 / 工具活动到来。三个浅色圆点整体呼吸(不逐个错拍)+
 * 一行状态文字(排队中… / 正在连接模型… / 模型响应较慢,已等待 N 秒…)。安静、克制:不弹窗、不遮挡。
 * 计时器只在占位存在期间运行(aboutToDisappear 里清掉);减弱动效时圆点静止(Windows 同)。
 */
import { Th, Metrics } from '../../theme/Theme'
import { t } from '../../model/I18n'
import { WaitState } from '../../model/RunFeedback'
import { waitText } from '../../model/StreamUi'

/** Windows @keyframes hmh-wait 1.6s: 0.35 ↔ 1, 一个半程 800ms */
const DOT_FADE_MS = 800

@Component
export struct WaitIndicator {
  @Prop wait: WaitState | null = null
  @Prop locale: string = 'zh'
  @StorageProp('themeRev') themeRev: number = 0
  @State now: number = 0
  @State lit: boolean = false
  private tickTimer: number = -1
  private dotTimer: number = -1
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private L(k: string): string {
    return t(k, this.locale === 'en' ? 'en' : 'zh')
  }

  aboutToAppear(): void {
    this.now = Date.now()
    this.tickTimer = setInterval(() => {
      this.now = Date.now()
    }, 1000)
    if (Th.dur(DOT_FADE_MS) === 0) {
      this.lit = true   // 减弱动效: 圆点静止(Windows 减弱动效时 .wait-dots 不做动画)
      return
    }
    this.dotTimer = setInterval(() => {
      this.lit = !this.lit
    }, DOT_FADE_MS)
  }

  aboutToDisappear(): void {
    if (this.tickTimer >= 0) {
      clearInterval(this.tickTimer)
      this.tickTimer = -1
    }
    if (this.dotTimer >= 0) {
      clearInterval(this.dotTimer)
      this.dotTimer = -1
    }
  }

  build() {
    Row({ space: 10 }) {
      Row({ space: 4 }) {
        Row().width(6).height(6).borderRadius(3).backgroundColor(this.tc(Th.c.label3))
        Row().width(6).height(6).borderRadius(3).backgroundColor(this.tc(Th.c.label3))
        Row().width(6).height(6).borderRadius(3).backgroundColor(this.tc(Th.c.label3))
      }
      .justifyContent(FlexAlign.Center)
      .alignItems(VerticalAlign.Center)
      .opacity(this.lit ? 1 : 0.35)
      .animation({ duration: Th.dur(DOT_FADE_MS), curve: Curve.EaseInOut })
      if (this.wait !== null) {
        Text(this.label())
          .fontSize(Metrics.fontBody)
          .fontColor(this.tc(Th.c.label2))
          .maxLines(1)
      }
    }
    .width('100%')
    .constraintSize({ minHeight: 30 })
    .alignItems(VerticalAlign.Center)
  }

  private label(): string {
    const w = this.wait as WaitState
    const u = waitText(w, this.now)
    return this.L(u.key).replace('{n}', String(u.n))
  }
}
