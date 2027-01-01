/**
 * OUPD1(OH-B1 A3): 有新版 → 「复制一行安装命令」对话框。
 * OUPD2(2027-01-02 取证机实测后改):主钮换成「下载安装包」—— 应用自己取回安装包、经系统「保存」对话框存进「下载」,
 *   用户到「文件管理 → 下载」里双击它就装上(这张系统的终端粘不进剪贴板, 见 model/ToolbarBiz.ets assetUrls);命令那一行留着做备选。
 *   居中卡片盖在整窗遮罩上:标题(发现新版本 vX)· 正文 · 一句「也可以用终端」· 命令框(一行等宽, 自动换行, 可长按选中)·
 *   按钮行(主「下载安装包」· 描边「复制安装命令」· 文字「打开终端」· 文字「打开发布页」· 文字「稍后」; 放不下换行)。
 * 本组件只回调, 不做下载 / 复制 / 打开终端 / 打开发布页; 遮罩点击 = onLater()。busy(下载中)= 主钮文字换成「正在下载…」且不响应。
 * 深开鸿没有应用内装包接口(公开 SDK 的 bundleManager 无 getBundleInstaller), 所以更新 = 用户在系统「终端」里
 *   粘贴这一行: 下载 → 另一家兜底 → `bm install -r` 覆盖安装(见 model/ToolbarBiz.ets installCommand)。
 * 颜色 / 圆角 / 间距只用 theme/Theme.ets 已有的 token(Th、Metrics、Motion), 不新造; 卡片样式照 Index 的连接引导卡
 *   (bgElevated · radiusSheet · title2 600 · 正文 label2 · 主钮 accent / ghost 钮透明底)。
 * 窄窗口(winW < 700): 卡片宽 = winW - 48, 不被裁切。
 */
import { Th, Metrics, Motion, FontStack } from '../theme/Theme'
import { t } from '../model/I18n'
import { installCommand, stripVersion } from '../model/ToolbarBiz'

@Component
export struct UpdateDialog {
  /** 新版本 tag, 如 v0.2.19 */
  @Prop tag: string = ''
  /** 当前版本号 */
  @Prop current: string = ''
  /** 这次检查命中的发布源(GITHUB_REPO / ATOMGIT_REPO) */
  @Prop repo: string = ''
  @Prop locale: string = 'zh'
  /** 窗口宽(Index 的 winW); 卡片宽 = min(560, winW - 48) */
  @Prop winW: number = 1280
  /** OUPD2:下载中(主钮换成「正在下载…」且不响应;Index 的 updBusy) */
  @Prop busy: boolean = false
  onDownload: () => void = () => {}
  onCopy: () => void = () => {}
  onOpenTerminal: () => void = () => {}
  onOpenRelease: () => void = () => {}
  onLater: () => void = () => {}
  @StorageProp('themeRev') themeRev: number = 0
  @State copyHover: boolean = false
  @State dlHover: boolean = false

  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖) */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  private cardW(): number {
    return Math.min(560, Math.max(0, this.winW - 48))
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      // 整窗遮罩(点按 = 稍后); 用 Rect 显式绘制(空 Column 在 Stack 内可能被 0 尺寸布局)
      Rect()
        .width(this.winW + 240)
        .height(4000)
        .fill(this.tc(Th.c.bgScrimStrong))
        .position({ x: -240, y: -1000 })
        .hitTestBehavior(HitTestMode.Default)
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .onClick(() => { this.onLater() })
      // 卡片
      Column({ space: 0 }) {
        // 标题里的版本号不带「v」:文案模板自己有一个 v(「发现新版本 v{v}」), tag 是带 v 的(v0.2.18)→ 真机 2027-01-01 01:54 弹出来是「vv0.2.18」
        Text(this.L('upd.title').replace('{v}', stripVersion(this.tag)))
          .fontSize(Metrics.fontTitle2)
          .fontWeight(600)
          .fontColor(this.tc(Th.c.label))
          .width('100%')
          .margin({ bottom: 8 })
        Text(this.L('upd.body').replace('{c}', this.current))
          .fontSize(Metrics.fontBody)
          .lineHeight(21)
          .fontColor(this.tc(Th.c.label2))
          .width('100%')
          .margin({ bottom: 14 })
        // OUPD2:命令是备选 —— 上面带一句说明(callout 12 · label3), 再是命令框
        Text(this.L('upd.termHint'))
          .fontSize(Metrics.fontCallout)
          .fontColor(this.tc(Th.c.label3))
          .width('100%')
          .margin({ bottom: 6 })
        // 命令框: 一行等宽文字, 自动换行; 次级底色 · 圆角 6 · 内边距 10; 可长按选中
        Text(installCommand(this.repo, this.tag))
          .fontSize(Metrics.fontCode)
          .lineHeight(Metrics.codeLH)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label))
          .backgroundColor(this.tc(Th.c.fillTertiary))
          .borderRadius(Metrics.radiusSm)
          .padding(10)
          .width('100%')
          .copyOption(CopyOptions.LocalDevice)
          .margin({ bottom: 14 })
        // 按钮行: 主 · 描边 · 文字 · 文字 · 文字; 放不下换成两行
        Flex({ direction: FlexDirection.Row, wrap: FlexWrap.Wrap, justifyContent: FlexAlign.End }) {
          // 主钮(.btn.primary: accent 底 白字 高 28 圆角 8)—— OUPD2:下载安装包;下载中不响应
          Text(this.L(this.busy ? 'upd.dlning' : 'upd.download'))
            .fontSize(Metrics.fontCallout)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tc(Th.c.onAccent))
            .height(Metrics.btnH)
            .padding({ left: Metrics.btnPadH, right: Metrics.btnPadH })
            .borderRadius(Metrics.btnRadius)
            .linearGradient(Th.solid(this.tc(this.dlHover && !this.busy ? Th.c.brandHover : Th.c.accent)))
            .opacity(this.busy ? 0.6 : 1)
            .margin({ left: 8 })
            .onHover((h: boolean) => { this.dlHover = h })
            .onClick(() => { if (!this.busy) { this.onDownload() } })
          // 描边钮(.btn.bordered: 1px stroke 描边 · 透明底 · label 字)—— OUPD1 的「复制安装命令」降到这里
          Text(this.L('upd.copy'))
            .fontSize(Metrics.fontCallout)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tc(Th.c.label))
            .height(Metrics.btnH)
            .padding({ left: Metrics.btnPadH, right: Metrics.btnPadH })
            .borderRadius(Metrics.btnRadius)
            .border({ width: 1, color: this.copyHover ? this.tc(Th.c.label2) : this.tc(Th.c.stroke) })
            .backgroundColor(this.copyHover ? this.tc(Th.c.fillTertiary) : Color.Transparent)
            .margin({ left: 8 })
            .onHover((h: boolean) => { this.copyHover = h })
            .onClick(() => { this.onCopy() })
          // 文字钮(.btn.ghost: 透明底 label 字)
          Text(this.L('upd.openTerm'))
            .fontSize(Metrics.fontCallout)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tc(Th.c.label))
            .height(Metrics.btnH)
            .padding({ left: Metrics.btnPadH, right: Metrics.btnPadH })
            .borderRadius(Metrics.btnRadius)
            .margin({ left: 8 })
            .onClick(() => { this.onOpenTerminal() })
          // 文字钮(.btn.ghost: 透明底 label 字)
          Text(this.L('tb.updateOpenBtn'))
            .fontSize(Metrics.fontCallout)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tc(Th.c.label))
            .height(Metrics.btnH)
            .padding({ left: Metrics.btnPadH, right: Metrics.btnPadH })
            .borderRadius(Metrics.btnRadius)
            .margin({ left: 8 })
            .onClick(() => { this.onOpenRelease() })
          Text(this.L('tb.updateLater'))
            .fontSize(Metrics.fontCallout)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tc(Th.c.label2))
            .height(Metrics.btnH)
            .padding({ left: Metrics.btnPadH, right: Metrics.btnPadH })
            .borderRadius(Metrics.btnRadius)
            .margin({ left: 8 })
            .onClick(() => { this.onLater() })
        }
        .width('100%')
      }
      .width(this.cardW())
      .padding({ top: 22, left: 24, bottom: 22, right: 24 })
      .backgroundColor(this.tc(Th.c.bgElevated))
      .borderRadius(Metrics.radiusSheet)
      .border({ width: 0.5, color: this.tc(Th.c.separator) })
      .shadow({ radius: 32, color: '#2e000000', offsetY: 12 })
      .opacity(this.themeRev >= 0 ? 1 : 1)
      .transition(TransitionEffect.OPACITY.animation({ duration: Th.dur(Motion.base), curve: Motion.ease }))
    }
    .width(this.winW)
    .hitTestBehavior(HitTestMode.Default)
  }
}
