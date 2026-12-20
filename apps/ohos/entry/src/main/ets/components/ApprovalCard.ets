/**
 * v7 审批卡(蓝本 §5.11 alert 式): 橙色 TriangleAlert 图标 + headline "需要批准:工具名" + 正文说明;
 *   目标/权限两行为分组键值; 参数预览 mono; 按钮右对齐: bordered"拒绝" + prominent"批准"。
 *   发丝描边 + shadow-md; **取消橙色粗边框**(v2 的 warnBg 底 + 1px warn 描边已删)。
 * 审批权威在 runtime: 本组件只发请求, 状态由 approvalDone 事件回收。
 * 兼容: SessionsPage(v2 旧页)仍以 { card, sessionId, onDecision } 调用 → locale 可选, 缺省 zh。
 */
import { Th, Metrics, FontStack } from '../theme/Theme'
import { ApprovalCard } from '../model/Types'
import { LucideIcon } from './LucideIcon'
import { t } from '../model/I18n'
import { approvalTarget, clipMiddle, approvalArgsPreview, isDangerousTool } from '../model/ApprovalRows'

@Component
export struct ApprovalCardView {
  card: ApprovalCard | null = null
  sessionId: string = ''
  @Prop locale: string = 'zh'
  @Prop approvalMode: string = ''
  onDecision: (granted: boolean) => void = (granted: boolean) => {}
  @State sending: boolean = false
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @State rejectHover: boolean = false
  @State approveHover: boolean = false

  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  build() {
    if (this.card !== null) {
      Column({ space: 10 }) {
        // headline: 橙色三角警示 + "需要批准"
        Row({ space: 10 }) {
          LucideIcon({ name: 'triangle-alert', side: 22, color: this.tc(Th.c.orange), strokeWidth: 2 })
          Text(this.L('stream.apprHead') + ': ' + this.card.name)
            .fontSize(Metrics.fontTitle3)
            .fontWeight(600)   // 蓝本 semibold; SDK FontWeight 无 SemiBold(数值 600)
            .fontColor(this.tc(Th.c.label))
            .layoutWeight(1)
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
        .alignItems(VerticalAlign.Top)

        // 正文说明(高风险工具措辞升级)
        Text(isDangerousTool(this.card.name) ? this.L('stream.apprBodyRisk') : this.L('stream.apprBody'))
          .fontSize(Metrics.fontBody)
          .lineHeight(Metrics.bodyLH)
          .fontColor(this.tc(Th.c.label2))
          .width('100%')

        // 分组单元格: 目标 / 权限 两行键值
        Column({ space: 0 }) {
          this.kvRow(this.L('stream.apprTarget'), this.targetText(), true)
          Row().width('100%').height(0.5).backgroundColor(this.tc(Th.c.separator))
          this.kvRow(this.L('stream.apprScope'), this.scopeText(), false)
        }
        .width('100%')
        .backgroundColor(this.tc(Th.c.bgGroupedCell))
        .borderRadius(Metrics.radiusCard)

        // 参数预览 mono
        if (approvalArgsPreview(this.card.args) !== '') {
          Text(approvalArgsPreview(this.card.args))
            .fontSize(Metrics.fontCode)
            .lineHeight(Metrics.codeLH)
            .fontFamily(FontStack.mono)
            .fontColor(this.tc(Th.c.label))
            .backgroundColor(this.tc(Th.c.fillTertiary))
            .borderRadius(Metrics.radiusSm)
            .padding({ left: 10, right: 10, top: 8, bottom: 8 })
            .width('100%')
            .constraintSize({ maxHeight: 180 })
            .maxLines(10)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }

        // 按钮右对齐: bordered 拒绝 + prominent 批准
        Row({ space: 10 }) {
          Row() {
            Text(this.L('stream.reject'))
              .fontSize(Metrics.fontBody)
              .fontColor(this.tc(Th.c.label))
          }
          .height(32)
          .padding({ left: 16, right: 16 })
          .borderRadius(Metrics.radiusSm)
          .border({ width: 1, color: this.rejectHover ? this.tc(Th.c.label2) : this.tc(Th.c.stroke) })
          .backgroundColor(this.rejectHover ? this.tc(Th.c.fillTertiary) : Color.Transparent)
          .opacity(this.sending ? 0.4 : 1)
          .onClick(() => this.decide(false))
          .onHover((h: boolean) => {
            this.rejectHover = h
          })
          Row() {
            Text(this.L('stream.approve'))
              .fontSize(Metrics.fontBody)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.tc(Th.c.onAccent))
          }
          .height(32)
          .padding({ left: 18, right: 18 })
          .borderRadius(Metrics.radiusSm)
          .linearGradient(Th.solid(this.approveHover ? this.tc(Th.c.brandHover) : this.tc(Th.c.accent)))
          .opacity(this.sending ? 0.4 : 1)
          .onClick(() => this.decide(true))
          .onHover((h: boolean) => {
            this.approveHover = h
          })
        }
        .width('100%')
        .justifyContent(FlexAlign.End)
      }
      .width('100%')
      .padding(14)
      .backgroundColor(this.tc(Th.c.bgElevated))
      .borderRadius(Metrics.radiusLg)
      .border({ width: 0.5, color: this.tc(Th.c.separator) })
      .shadow({ radius: 16, color: '#22000000', offsetX: 0, offsetY: 4 } as ShadowOptions)
      .alignItems(HorizontalAlign.Start)
      .opacity(this.themeRev >= 0 ? 1 : 1)
    }
  }

  @Builder
  kvRow(key: string, value: string, mono: boolean) {
    Row({ space: 12 }) {
      Text(key)
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .width(64)
      Text(value)
        .fontSize(Metrics.fontBody)
        .fontColor(value === this.L('stream.apprUnknown') ? this.tc(Th.c.label3) : this.tc(Th.c.label))
        .fontFamily(mono ? FontStack.mono : FontStack.sans)
        .layoutWeight(1)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .textAlign(TextAlign.End)
    }
    .width('100%')
    .height(30)
    .padding({ left: 10, right: 10 })
    .alignItems(VerticalAlign.Center)
  }

  private targetText(): string {
    if (this.card === null) {
      return ''
    }
    const tgt = approvalTarget(this.card.args as Object)
    return tgt === '' ? this.L('stream.apprUnknown') : clipMiddle(tgt, 120)
  }

  /** "权限"行 = 审批模式(ask/auto, 运行时真实状态); 内核事件不带独立权限字段, 不伪造档位 */
  private scopeText(): string {
    const m = this.approvalMode
    if (m === 'auto' || m === 'ask') {
      return this.L('stream.apprMode.' + m)
    }
    return this.L('stream.apprMode.ask')
  }

  private decide(granted: boolean): void {
    if (this.sending) {
      return
    }
    this.sending = true
    this.onDecision(granted)
  }
}
