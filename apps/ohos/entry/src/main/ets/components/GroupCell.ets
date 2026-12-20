/**
 * v7 棒 O2-f · 分组单元格容器(蓝本 §2.2 bgGroupedCell / §3 L3 分组内容)
 *
 * 为什么要独立组件: 父组件 build() 内的 @Builder 即使被值参 themeRev 触发重执行, 其内部
 * `Column().backgroundColor(Th.c.bgGroupedCell)` 这类**匿名容器直接读静态类属性**的节点不建立状态依赖,
 * 热切换主题时不重绘(O2-e 实测: 冷启动深色正确, 热切换卡片仍白)。独立 @Component 自带
 * `@StorageProp('themeRev')` 并在 build() 里引用 → themeRev 变化触发**整个 build() 重跑**, 所有 Th.c.* 重新求值。
 *
 * 用法:
 *   GroupCell({ content: this.cellRows })          // cellRows 为无参 @Builder, 内部用 KvRow / GroupHairline
 *   KvRow({ k: 'provider', v: 'openai', mono: false })
 *   GroupHairline()
 *
 * v7 O3-4(D1, Windows Inspector.tsx L64-98 + panels.css L20-32):
 *   - GroupHeading: 分组标题(body 13 semibold label2, padding 0 4)
 *   - KvRow: 行高 ≥30; copyable=true 时值按钮(mono callout 12 + 省略 + 点击复制 → components/Toast 的 toast() 发给 Index)
 */
import { pasteboard } from '@kit.BasicServicesKit'
import { FontStack, Th, Metrics } from '../theme/Theme'
import { t } from '../model/I18n'
import { AppStore } from '../model/AppStore'
import { toast } from './Toast'
import { LogRow } from '../model/Types'
import { tipHover, tipHide } from './Tooltip'

/** LOC-3Tc: CopyValue 的提示锚点序号(同一页可能有多个实例;id 相同的话提示只会锚到第一个) */
let copySeq: number = 0
function nextCopyTipId(): string {
  copySeq = copySeq + 1
  return 'tip-copy-' + copySeq.toString()
}

/** 分组单元格: 白/深灰圆角卡, 子内容由调用方 @Builder 提供(子项请用 KvRow / GroupHairline 以随主题刷新) */
@Component
export struct GroupCell {
  @BuilderParam content: () => void = this.empty
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  @Builder
  empty() {
  }

  build() {
    Column({ space: 0 }) {
      this.content()
    }
    .width('100%')
    .padding({ top: 4, bottom: 4 })   // O3-17: Windows .dock-cell padding space-xs 0(panels.css L22)
    .backgroundColor(this.tc(Th.c.bgGroupedCell))
    .borderRadius(Metrics.radiusCard)
    .clip(true)
    .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .dock-cell / .logs-list = shadow-sm(panels.css L22); 实测 KaihongOS Column 容器 Blur 投影 ≤2 级不可见(平台约束, 见 FIX-41 对账表)
    .opacity(this.themeRev >= 0 ? 1 : 1)   // 主题依赖(themeRev 变 → 整个 build 重跑)
  }
}

/** 分组标题(Windows .dock-group-title: padding 0 4px, body 13 semibold, label-secondary) */
@Component
export struct GroupHeading {
  @Prop text: string = ''
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  build() {
    Text(this.text === '' ? ' ' : this.text)
      .fontSize(Metrics.fontBody)
      .fontWeight(600)
      .fontColor(this.tc(Th.c.label2))
      .maxLines(1)
      .textOverflow({ overflow: TextOverflow.Ellipsis })
      .width('100%')
      .padding({ left: 4, right: 4 })
      .opacity(this.themeRev >= 0 ? 1 : 1)
  }
}

/** 分组单元格内的发丝分隔线(蓝本 §2.1 separator 0.5; Windows .dock-row + .dock-row::before left 12 right 0) */
@Component
export struct GroupHairline {
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  build() {
    // FIX-40: Windows 行间发丝线 = 0.5px 8% 黑, 渲染成 1px #EBEBEB; KaihongOS Divider 0.5 宽半透明被抗锯齿摊成 #F9F9F9 近不可见
    // → 宽 1 + 不透明等效色 Th.c.hairline(FIX-39 DiffPane 已验); 布局不变(Divider 本身占 1 行高)
    // 布局高(本平台 Divider 高取整: strokeWidth 0.5 → 占 0; 1 → 占 1, 会把行高撑成 31、证据页累积下移 5px)
    // → strokeWidth 1 + margin { top: 1, bottom: -2 }: 线画在自身顶部(= Windows .dock-row::before top:0, 下一行第 1 像素 y160), 布局净高 0, 行距仍 30。
    //   top 1: 本平台首行盒 [129,159) 对 Windows [130,160)(GroupHeading 行高取整差 1, text y 两端一致), 不补则线落 y159。
    // 试过 height(0.5)(把线裁成半像素, 回到 #FAFAFA 不可见)、margin -0.25(被取整成 -1, 行距 29)、margin top -1(线落到上一行底 y158, 比 Windows 高 2)
    Divider()
      .strokeWidth(1)
      .color(this.tc(Th.c.hairline))
      .margin({ left: 12, top: 1, bottom: -2 })
      .opacity(this.themeRev >= 0 ? 1 : 1)
  }
}

/** 可复制值(Windows MonoValue L85-98: mono callout + 省略 + 点击复制 → toast "已复制 …") */
@Component
export struct CopyValue {
  @Prop text: string = ''
  @Prop alignEnd: boolean = true
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @StorageProp('localeRev') localeRev: number = 0
  @State pressed: boolean = false
  /** LOC-3Tc: 本实例的锚点 id = tip-copy-<序号>(Windows MonoValue 的 Tip) */
  private tipAnchor: string = nextCopyTipId()

  private L(key: string): string {
    return t(key, AppStore.get().locale === 'en' ? 'en' : 'zh')
  }

  private async copy(): Promise<void> {
    let ok = false
    try {
      const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, this.text)
      await pasteboard.getSystemPasteboard().setData(data)
      ok = true
    } catch (e) {
      ok = false
    }
    toast(ok ? this.L('dock.copiedPrefix') + this.text : this.L('dock.copyFailed'), ok ? 'success' : 'error', ok ? 2500 : 4000)
  }

  /** LOC-3Tc: Windows Inspector.tsx L94 的提示文案 = 「点击复制 · <值>」 */
  private tipLabel(): string {
    return this.L('dock.copyTip') + ' · ' + this.text
  }

  build() {
    Text(this.text === '' ? '—' : this.text)
      .fontSize(Metrics.fontCallout)
      .fontColor(this.tc(Th.c.label))
      .fontFamily(FontStack.mono)
      .maxLines(1)
      .textOverflow({ overflow: TextOverflow.Ellipsis })
      .flexShrink(1)
      .textAlign(this.alignEnd ? TextAlign.End : TextAlign.Start)
      .padding({ left: 6, right: 6, top: 2, bottom: 2 })
      .borderRadius(Metrics.radiusMd)
      .backgroundColor(this.pressed ? this.tc(Th.c.fillPrimary) : Color.Transparent)
      .constraintSize({ maxWidth: 232 })
      .accessibilityText(this.text)
      .id(this.tipAnchor)
      .onHover((h: boolean) => { tipHover(this.tipAnchor, this.tipLabel(), h) })
      .opacity(this.themeRev >= 0 ? 1 : 1)
      .opacity(this.localeRev >= 0 ? 1 : 1)
      .onClick(() => {
        tipHide()
        this.pressed = true
        this.copy()
        setTimeout(() => { this.pressed = false }, 160)
      })
  }
}

/**
 * 键值行(蓝本 §5.10 检查器 / Windows Row L75-82 + .dock-row L23-26):
 *   键 callout 12 label2 左 / 值 body 13 右对齐; 行高 ≥30; padding 4 10 4 12。
 *   copyable=true → 值为 CopyValue(mono + 省略 + 点击复制); 否则普通文本(mono 可选)。
 *   行间发丝线由调用方在两行之间放 GroupHairline(Windows .dock-row + .dock-row::before)。
 */
@Component
export struct KvRow {
  @Prop k: string = ''
  @Prop v: string = ''
  @Prop mono: boolean = false
  @Prop copyable: boolean = false
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  build() {
    Row({ space: 8 }) {
      Text(this.k === '' ? ' ' : this.k)
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .maxLines(1)
        .flexShrink(0)
      Blank()
      if (this.copyable) {
        CopyValue({ text: this.v })
      } else {
        Text(this.v === '' ? '—' : this.v)
          .fontSize(Metrics.fontBody)
          .fontColor(this.tc(Th.c.label))
          .fontFamily(this.mono ? FontStack.mono : 'system')
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .flexShrink(1)
          .textAlign(TextAlign.End)
      }
    }
    .width('100%')
    .height(30)   // O3-17: Windows .dock-row min-height 30; ArkUI 13 号字默认行高 23 + pad 8 = 31 → 锁 30
    .padding({ left: 12, right: 10, top: 4, bottom: 4 })
    .alignItems(VerticalAlign.Center)
    .opacity(this.themeRev >= 0 ? 1 : 1)
  }
}

/** 占位单元格(变更/证据/远程/仓库页签): bgGroupedCell 卡 + callout label2 文本 */
@Component
export struct PlaceholderCell {
  @Prop note: string = ''
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  build() {
    Column({ space: 0 }) {
      Text(this.note)
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .width('100%')
        .padding(12)
    }
    .width('100%')
    .backgroundColor(this.tc(Th.c.bgGroupedCell))
    .borderRadius(Metrics.radiusCard)
    .clip(true)
    .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .dock-cell / .logs-list = shadow-sm(panels.css L22); 实测 KaihongOS Column 容器 Blur 投影 ≤2 级不可见(平台约束, 见 FIX-41 对账表)
    .opacity(this.themeRev >= 0 ? 1 : 1)
  }
}

/** 日志单元格(FIX-5 D6 = Windows .logs-list font text-code + .log-row: flex gap 8, padding 2 4 2 12, 底 0.5 发丝线; last-child 无线)
 *  行 = <log-sid label2 不缩>{sid}</span> + <log-text label 可换行>{text}</span>; 卡底 bgGroupedCell, mono */
@Component
export struct LogsCell {
  @Prop lines: LogRow[] = []
  @Prop emptyText: string = ''
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  /** FIX-2(1) 同类保护(见 Composer.att 注): @Prop 数组在 update 周期可能读成 undefined */
  private rows(): LogRow[] {
    return Array.isArray(this.lines) ? this.lines : []
  }

  private sidOf(r: LogRow): string {
    return r !== null && r !== undefined && typeof r.sid === 'string' ? r.sid : ''
  }

  private textOf(r: LogRow): string {
    return r !== null && r !== undefined && typeof r.text === 'string' ? r.text : ''
  }

  build() {
    Column({ space: 0 }) {
      if (this.rows().length === 0) {
        Text(this.emptyText)   // .empty-hint(app.css L336: padding 16, body 13/16)— FIX-39
          .fontSize(Metrics.fontBody)
          .lineHeight(Metrics.bodyLH)
          .fontColor(this.tc(Th.c.label2))
          .width('100%')
          .padding(16)   // .empty-hint padding space-lg(16)— FIX-39
      } else {
        ForEach(this.rows(), (row: LogRow, idx: number) => {
          Row({ space: 8 }) {
            Text(this.sidOf(row))
              .fontSize(Metrics.fontCode)
              .fontColor(this.tc(Th.c.label2))
              .fontFamily(FontStack.mono)
              .flexShrink(0)
            Text(this.textOf(row))
              .fontSize(Metrics.fontCode)
              .lineHeight(Metrics.codeLH)
              .fontColor(this.tc(Th.c.label))
              .fontFamily(FontStack.mono)
              .layoutWeight(1)
          }
          .width('100%')
          .alignItems(VerticalAlign.Top)
          .padding({ left: 12, right: 4, top: 2, bottom: 2 })
          if (idx < this.rows().length - 1) {
            GroupHairline()
          }
        }, (row: LogRow, idx: number) => idx.toString())
      }
    }
    .width('100%')
    .backgroundColor(this.tc(Th.c.bgGroupedCell))
    .borderRadius(Metrics.radiusCard)
    .clip(true)
    .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .dock-cell / .logs-list = shadow-sm(panels.css L22); 实测 KaihongOS Column 容器 Blur 投影 ≤2 级不可见(平台约束, 见 FIX-41 对账表)
    .opacity(this.themeRev >= 0 ? 1 : 1)
  }
}
