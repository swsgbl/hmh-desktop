/**
 * v7 O3-5 · D4 变更页签(Windows Inspector.tsx DiffPane L198-232 + panels.css .diff-* 1:1)
 *   组「Git 变更」:
 *     d === null            → empty-hint「加载中…」/「host 未连接」
 *     d.git === false       → empty-hint「非 git 工作区(cwd)」
 *     d.git === true        → fs-preview-head「cwd(git 变更 N 项,只读)」
 *                             + 列表(行: 状态字母 18×18 圆角 4 semibold 彩字 + 文字标签 semibold + 路径 break-all)
 *                               字母: 含 D → del / 含 A|? → add / 其余 mod(Windows L210-212; 空字母补 'M')
 *                             + 「(无变更)」空态 + diffstat 等宽块(.tool-io.out: padding 8 12, code 12/18, max-h 220)
 *   数据源: GET /api/diff?sessionId=<activeSession>(routes/sessions.ts L82; 无 sid → 内核 wsRoot())
 *   加载时机 = Windows App.tsx L931-933: 切到页签 且 host ready → 每次切都刷(diff 是只读快照)
 *   平台坑: @Prop 在 update 周期可能读成 undefined → 数组/对象读前守卫(rows() / hasStat()); 颜色一律走 tc() 主题出口。
 */
import { hilog } from '@kit.PerformanceAnalysisKit'
import { AppStore } from '../model/AppStore'
import { t } from '../model/I18n'
import { FontStack, Th, Metrics } from '../theme/Theme'
import { DiffEntry, DiffResp } from '../model/Types'
import { diffQuery, parseDiff, diffKind, diffLetter, notGitText, gitChangesText } from '../model/DockBiz'
import { GroupCell, GroupHeading } from '../components/GroupCell'
import { tipHover } from '../components/Tooltip'

@Component
export struct DiffPane {
  @Prop hostReady: boolean = false
  @Prop sessionId: string = ''
  /** 每次切到页签 +1 → 重拉(Windows 切页签即刷) */
  @Prop @Watch('onRev') rev: number = 0
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('localeRev') localeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → themeRev 变 → 此处重算; getter 出口在本平台冷启动即崩) */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private store: AppStore = AppStore.get()
  @State data: DiffResp | null = null

  /** O3-12 K: 方法出口读 this.localeRev → 登记依赖(此前读 store.locale 非响应式, 切语言后检查器残留) */
  private L(key: string): string {
    const lc = this.localeRev >= 0 ? (AppStorage.get<string>('locale') ?? this.store.locale) : this.store.locale
    return t(key, lc === 'en' ? 'en' : 'zh')
  }

  aboutToAppear(): void {
    this.load()
  }

  onRev(): void {
    this.load()
  }

  private async load(): Promise<void> {
    if (!this.hostReady) {
      return
    }
    try {
      const resp = await this.store.api().getJson<Object>(diffQuery(this.sessionId))
      const r = parseDiff(resp as Object)
      if (r !== null) {
        this.data = r
      }
    } catch (e) {
      hilog.info(0xD002200, 'hmh', 'DiffPane.load failed: %{public}s', (e as Error).message)
    }
  }

  /** @Prop/嵌套对象在 update 周期可能读成 undefined → 守卫 */
  private rows(): DiffEntry[] {
    if (this.data === null || this.data === undefined) {
      return []
    }
    return Array.isArray(this.data.changed) ? this.data.changed : []
  }

  private hasStat(): boolean {
    return this.data !== null && this.data !== undefined && typeof this.data.stat === 'string' && this.data.stat !== ''
  }

  private cwdText(): string {
    return this.data !== null && this.data !== undefined && typeof this.data.cwd === 'string' ? this.data.cwd : ''
  }

  private isGit(): boolean {
    return this.data !== null && this.data !== undefined && this.data.git === true
  }

  private stateLabel(kind: string): string {
    if (kind === 'del') {
      return this.L('dock.diffStateDel')
    }
    if (kind === 'add') {
      return this.L('dock.diffStateAdd')
    }
    return this.L('dock.diffStateMod')
  }

  /** LOC-3Tc: 状态字母的提示锚点(每行一个;parity-map 按 tip-diff-state 前缀认它) */
  private diffTipId(idx: number): string {
    return 'tip-diff-state-' + idx.toString()
  }

  private stateColor(kind: string): string {
    if (kind === 'del') {
      return this.tc(Th.c.redText)
    }
    if (kind === 'add') {
      return this.tc(Th.c.greenText)
    }
    return this.tc(Th.c.orangeText)
  }

  // ================= 列表区(.fs-list + .diff-row: gap 8, padding 2 4 2 12) =================
  @Builder
  listBody() {
    if (this.rows().length === 0) {
      Text(this.L('dock.noChanges'))   // .empty-hint — FIX-39
        .fontSize(Metrics.fontBody)
        .lineHeight(Metrics.bodyLH)
        .fontColor(this.tc(Th.c.label2))
        .width('100%')
        .padding(16)
    } else {
      ForEach(this.rows(), (c: DiffEntry, idx: number) => {
        Row({ space: 8 }) {
          Text(diffLetter(c.state))
            .id(this.diffTipId(idx))   // O3-16: 结构导出 → role=img「修改 (M)」(Windows .diff-state role="img" aria-label, Inspector.tsx L218)
            .fontSize(Metrics.fontFootnote)
            .fontWeight(600)
            .fontColor(this.stateColor(diffKind(c.state)))
            .textAlign(TextAlign.Center)
            .width(18)
            .height(18)
            .borderRadius(Metrics.radiusXs)
            .backgroundColor(Color.Transparent)
            .accessibilityText(this.stateLabel(diffKind(c.state)) + ' (' + diffLetter(c.state) + ')')
            .onHover((h: boolean) => { tipHover(this.diffTipId(idx), this.stateLabel(diffKind(c.state)) + ' (' + diffLetter(c.state) + ')', h) })
          Text(this.stateLabel(diffKind(c.state)))
            .fontSize(Metrics.fontFootnote)
            .fontWeight(600)
            .fontColor(this.stateColor(diffKind(c.state)))
            .maxLines(1)
            .flexShrink(0)
          Text(c.path)
            .fontSize(Metrics.fontFootnote)
            .fontColor(this.tc(Th.c.label))
            .fontFamily(FontStack.mono)
            .layoutWeight(1)
            .flexShrink(1)
            .wordBreak(WordBreak.BREAK_ALL)
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
        .padding({ left: 12, right: 4, top: 2, bottom: 2 })
      }, (c: DiffEntry) => c.state + ':' + c.path)
    }
  }

  build() {
    Column({ space: 6 }) {
      GroupHeading({ text: this.L('dock.groupChanges') })
      GroupCell({ content: () => { this.cellBody() } })
    }
    .width('100%')
    .flexShrink(0)
    .opacity(this.themeRev >= 0 ? 1 : 1)
  }

  @Builder
  cellBody() {
    Column({ space: 0 }) {
      if (this.data === null) {
        Text(this.hostReady ? this.L('dock.loading') : this.L('dock.hostNotConnected'))   // .empty-hint — FIX-39
          .fontSize(Metrics.fontBody)
          .lineHeight(Metrics.bodyLH)
          .fontColor(this.tc(Th.c.label2))
          .width('100%')
          .padding(16)   // .empty-hint padding space-lg(16)— FIX-39
      } else if (!this.isGit()) {
        Text(notGitText(this.L('insp.notGit'), this.cwdText()))   // .empty-hint — FIX-39
          .fontSize(Metrics.fontBody)
          .lineHeight(Metrics.bodyLH)
          .fontColor(this.tc(Th.c.label2))
          .width('100%')
          .padding(16)   // .empty-hint padding space-lg(16)— FIX-39
      } else {
        // fs-preview-head(panels.css L45: padding 0 4px; callout 12/15 label2; 在卡内紧贴卡上内边距 4, 自己不留上下内边距 — FIX-39)
        Text(gitChangesText(this.L('insp.gitChanges'), this.cwdText(), this.rows().length))
          .fontSize(Metrics.fontCallout)
          .lineHeight(Metrics.calloutLH)
          .fontColor(this.tc(Th.c.label2))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
          .padding({ left: 4, right: 4 })
        Scroll() {
          Column({ space: 0 }) {
            this.listBody()
          }
          .width('100%')
        }
        .width('100%')
        .constraintSize({ maxHeight: 220 })
        .scrollBar(BarState.Auto)
        .align(Alignment.TopStart)
        .edgeEffect(EdgeEffect.None)
        if (this.hasStat()) {
          // .tool-io border-top: 0.5px solid separator, 整卡宽无缩进(app.css L273)— FIX-39 补线(GroupHairline 有左缩进 12, 是行间线, 不能用)
          // 颜色用 hairline 不透明等效色: 真机像素实证 Divider(#14000000) 渲染成 #FDFDFD 近不可见, Windows 同处 y=189 为 #EBEBEB
          Divider()
            .strokeWidth(1)   // 0.5 在 KaihongOS 被抗锯齿摊薄成 #FAFAFA(真机实证); 1 整像素 = Windows #EBEBEB 实线
            .color(this.tc(Th.c.hairline))
            .width('100%')
          // diffstat(.tool-io.out: padding 8 12, code 12/18, color label, max-h 220)
          Scroll() {
            Text(this.data.stat)
              .fontSize(Metrics.fontCallout)
              .lineHeight(18)
              .fontFamily(FontStack.mono)
              .fontColor(this.tc(Th.c.label))
              .width('100%')
              .copyOption(CopyOptions.LocalDevice)
          }
          .width('100%')
          .constraintSize({ maxHeight: 220 })
          .padding({ left: 12, right: 12, top: 8, bottom: 8 })
          .scrollBar(BarState.Auto)
          .align(Alignment.TopStart)
          .edgeEffect(EdgeEffect.None)
        }
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }
}
