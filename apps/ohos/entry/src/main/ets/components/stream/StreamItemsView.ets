/**
 * v7 O3-10 会话流统一列表(基准 W3 15f63cf components/ChatStream.tsx: 单一 items 交错列表, 回放 + 实时同序)。
 *   E1 用户气泡: align end, max-w 72%, pad 8×14, r 18/18/6/18, bg-bubble, 正文 15/22
 *      LOC-F3b: 内核排队中的那条(queuedId 认得它)气泡下方加一行小胶囊「排队中」(Windows UserBubble / .turn.user-queued)
 *   E2 助手正文: MarkdownView(markdown=true); 流式末尾 streamBuf 也走 Markdown + 2×16 呼吸光标
 *   E4 工具: segmentItems → 连续工具段内 groupTools(≥2 已完成合并「N 个步骤」) → ToolRowCard
 *   E5 审批: ApprovalCardV7(decided → 结果行)
 *   E6 交付物: min-h 34, pad 6×12, r10, bg-grouped-cell shadow-sm, 绿 FileCheck 16 + mono 12 文件名 + 右注 artifactHint
 *   E8 失败卡: system turn(pad 12×16 r10 bg-elevated shadow-sm) 里放 ErrorCardV7(一句人话 + 查看详情) + mono 溯源行(Windows .err-meta)
 *   turnsum: footnote 10 secondary 左对齐
 *   LOC-F3b 新增: 思考块(ThinkingBlock)、等待占位(WaitIndicator, 发出之后、第一段内容之前, 排在列表末尾)
 * 平台: @Prop 对象可能读成 undefined → 读属性前守卫; 列表用 ForEach + 稳定 key。
 *       key 带会变的内容(model/StreamUi.ets itemSegKey):同 key 不重跑 itemGen —— 审批卡决定后不重画(O3-10 E5)、
 *       进行中的思考块不来新字都会这样。思考块 / 失败卡的展开态由本组件持有(openThink / openErr), 节点重建后仍是展开。
  *       LOC-F3y: key 前面带会话号(keyOf)—— 历史条目的 id 每个会话都一样(h-u-N / h-a-N), 切会话的两次更新落在同一帧时节点会被原样复用, 停在上一个会话的文字上。
 */
import { StreamItem, ToolBlock, ToolGroup, groupTools, toolSegKey } from '../../model/StreamItems'
import { Th, Metrics, FontStack } from '../../theme/Theme'
import { LucideIcon } from '../LucideIcon'
import { MarkdownView } from './Markdown'
import { ToolRowCard } from './ToolRowCard'
import { ApprovalCardV7 } from './ApprovalCardV7'
import { ThinkingBlock } from './ThinkingBlock'
import { ErrorCardV7 } from './ErrorCardV7'
import { WaitIndicator } from './WaitIndicator'
import { WaitState } from '../../model/RunFeedback'
import { itemSegKey, idIn, idSet } from '../../model/StreamUi'
import { t } from '../../model/I18n'
import { turnSumText } from '../../model/TurnItems'

/** 一段 = 一个非工具条目 或 一串工具(已 groupTools) */
export class Seg {
  item: StreamItem | null = null
  tools: ToolBlock[] = []
}

export function segmentItems(items: StreamItem[]): Seg[] {
  const out: Seg[] = []
  let run: StreamItem[] = []
  const flush = (): void => {
    if (run.length > 0) {
      const s = new Seg()
      s.tools = groupTools(run)
      out.push(s)
      run = []
    }
  }
  for (const it of items) {
    if (it.kind === 'tool') {
      run.push(it)
      continue
    }
    flush()
    const s = new Seg()
    s.item = it
    out.push(s)
  }
  flush()
  return out
}

@Component
export struct StreamItemsView {
  @Prop items: StreamItem[] = []
  @Prop @Watch('onSessionChange') sessionId: string = ''
  @Prop locale: string = 'zh'
  @Prop streaming: boolean = false
  @Prop streamBuf: string = ''
  @Prop sending: boolean = false
  /** LOC-F3b(Windows ChatStream wait): 发出之后、第一段内容之前的等待(助手占位 + 状态文字);null = 不显示 */
  @Prop wait: WaitState | null = null
  /** LOC-F3b(Windows ChatStream queuedId): 内核排队中的那条用户消息(气泡下方标「排队中」);'' = 没有 */
  @Prop queuedId: string = ''
  onDecide: (id: string, granted: boolean) => void = (id: string, granted: boolean) => {}
  /** LOC-F3b(Windows onSetupModel): 失败卡里的「去配置」(打开设置 › 模型服务) */
  onSetupModel: () => void = () => {}
  @StorageProp('themeRev') themeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private L(k: string): string {
    return t(k, this.locale === 'en' ? 'en' : 'zh')
  }
  @State breath: boolean = false
  /** FIX-19: ids of tool cards currently expanded (reported by ToolRowCard.onOpen); part of the segment key */
  @State openIds: string[] = []
  /** LOC-F3b: 展开的思考块 / 失败卡的 id(见文件头) */
  @State openThink: string[] = []
  @State openErr: string[] = []
  private cursorTimer: number = -1

  /** FIX-19: child card expand state -> parent key set (no rebuild loop: only touched on a click) */
  private onToolOpen(id: string, open: boolean): void {
    if (id === '') {
      return
    }
    const has = this.openIds.indexOf(id) >= 0
    if (open && !has) {
      this.openIds = this.openIds.concat([id])
    } else if (!open && has) {
      this.openIds = this.openIds.filter((x) => x !== id)
    }
  }

  private onThinkToggle(id: string, open: boolean): void {
    this.openThink = idSet(this.openThink, id, open)
  }

  private onErrToggle(id: string, open: boolean): void {
    this.openErr = idSet(this.openErr, id, open)
  }

  /** 换会话 / 新建会话: 展开态不带过去(Windows <details> 的状态随节点销毁) */
  private onSessionChange(): void {
    this.openThink = []
    this.openErr = []
  }


  /** LOC-F3y: 分段的 key 前面带上会话号。历史条目的 id 每个会话都一样(h-u-N / h-a-N), 同 key 不重跑 itemGen ——
   *  切会话时「换成新状态」与「回放历史」两次更新落在同一帧, 列表就把上一个会话的节点原样复用, 停在它的文字上(取证机上 20 次切换里 6 次) */
  private keyOf(k: string): string {
    return `${this.sessionId}|${k}`
  }

  aboutToDisappear(): void {
    if (this.cursorTimer >= 0) {
      clearInterval(this.cursorTimer)
      this.cursorTimer = -1
    }
  }

  build() {
    Column({ space: 12 }) {
      if (Array.isArray(this.items)) {
        ForEach(segmentItems(this.items), (s: Seg, si: number) => {
          if (s.tools.length > 0) {
            Column({ space: 4 }) {
              ForEach(s.tools, (b: ToolBlock, bi: number) => {
                ToolRowCard({ block: b, locale: this.locale, onOpen: (id: string, open: boolean) => this.onToolOpen(id, open) })
              }, (b: ToolBlock, bi: number) => this.keyOf(`tb:${si}:${bi}:${b.isGroup ? (b.group as ToolGroup).id : (b.tool as StreamItem).id}:${(b.tool as StreamItem)?.outputPreview === null ? 'r' : 'd'}`))
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
          } else if (s.item !== null) {
            this.itemView(s.item)
          }
        }, (s: Seg, si: number) => this.keyOf(s.item !== null ? itemSegKey(si, s.item, this.queuedId, this.openThink, this.openErr) : toolSegKey(si, s.tools, this.openIds)))
        // O3-10 E5 真机实证: 审批段 key 不含 decided → 决定后节点复用, @Builder itemView 不重跑,
        // 卡片停在「待决定」态(点击已生效、/api/approve 已 404)。把 decided 编进 key, 状态一变节点重建 → 结果行。
      }
      // 流式缓冲(Windows streaming turn: markdown=true + 末尾 cursor 2×16 呼吸 1s)
      if (this.streaming && this.streamBuf !== '') {
        Row({ space: 0 }) {
          Column() {
            MarkdownView({ text: this.streamBuf, markdown: true, locale: this.locale })
          }
          .layoutWeight(1)
          Row()
            .width(2)
            .height(16)
            .borderRadius(1)
            .linearGradient(Th.solid(this.tc(Th.c.accent)))
            .opacity(this.breath ? 1 : 0.25)
            .animation({ duration: Th.dur(1000), curve: Curve.EaseInOut })
            .margin({ left: 2, bottom: 4 })
            .onAppear(() => {
              this.breath = true
              if (this.cursorTimer < 0) {
                this.cursorTimer = setInterval(() => {
                  this.breath = !this.breath
                }, 1000)
              }
            })
        }
        .width('100%')
        .alignItems(VerticalAlign.Bottom)
      }
      // LOC-F3b(Windows ChatStream L200): 等待占位排在列表末尾;wait 为 null 时组件不存在(计时器随之停)
      if (this.wait !== null) {
        WaitIndicator({ wait: this.wait, locale: this.locale })
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  /** E1 用户气泡(Windows .turn.user) */
  @Builder
  userBubble(it: StreamItem) {
    Text(it.text)
      .fontSize(Metrics.fontProse)
      .lineHeight(22)
      .fontColor(this.tc(Th.c.label))
      .padding({ left: 14, right: 14, top: 8, bottom: 8 })
      .backgroundColor(this.tc(Th.c.userBubble))
      .borderRadius({ topLeft: 18, topRight: 18, bottomLeft: 18, bottomRight: 6 })
      .alignSelf(ItemAlign.End)
      .constraintSize({ maxWidth: '72%' })
      .copyOption(CopyOptions.LocalDevice)
  }

  @Builder
  itemView(it: StreamItem) {
    if (it.kind === 'user') {
      if (this.queuedId !== '' && it.id === this.queuedId) {
        // LOC-F3b(Windows UserBubble queued): .turn.user-queued = 纵向、靠右、间距 4;气泡下一行小胶囊「排队中」
        // (高 18, 内边距 0 7, 圆角 full, fill-secondary, subheadline 11 medium, secondary)
        Column({ space: 4 }) {
          this.userBubble(it)
          Text(this.L('stream.queuedTag'))
            .fontSize(Metrics.fontSubhead)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tc(Th.c.label2))
            .height(18)
            .padding({ left: 7, right: 7 })
            .borderRadius(Metrics.radiusFull)
            .backgroundColor(this.tc(Th.c.fillSecondary))
            .alignSelf(ItemAlign.End)
            .id('user-queued-tag')
        }
        .width('100%')
        .alignItems(HorizontalAlign.End)
      } else {
        this.userBubble(it)
      }
    } else if (it.kind === 'assistant') {
      // E2 助手正文(Markdown 子集)
      Column() {
        MarkdownView({ text: it.text, markdown: true, locale: this.locale })
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    } else if (it.kind === 'thinking') {
      // LOC-F3b: 模型的思考与正文分开渲染(Windows ThinkingBlock)
      ThinkingBlock({
        it: it,
        locale: this.locale,
        open: idIn(this.openThink, it.id),
        onToggle: (id: string, o: boolean) => this.onThinkToggle(id, o)
      })
    } else if (it.kind === 'approval') {
      ApprovalCardV7({ item: it, locale: this.locale, busy: this.sending, onDecide: (id: string, g: boolean) => this.onDecide(id, g) })
    } else if (it.kind === 'artifact') {
      // E6 交付物行
      Row({ space: 8 }) {
        LucideIcon({ name: 'file-check', side: 16, color: this.tc(Th.c.greenText) })
        Text(it.relPath !== '' ? it.relPath : it.title)
          .fontSize(Metrics.fontCode)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label))
          .layoutWeight(1)
        Text(this.L('stream.artifactHint'))
          .fontSize(Metrics.fontCallout)
          .fontColor(this.tc(Th.c.label2))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .flexShrink(1)
      }
      .constraintSize({ minHeight: 34 })
      .padding({ left: 12, right: 12, top: 6, bottom: 6 })
      .backgroundColor(this.tc(Th.c.bgGroupedCell))
      .borderRadius(Metrics.radiusCard)
      .shadow({ radius: 4, color: '#0a000000', offsetX: 0, offsetY: 1 } as ShadowOptions)
      .alignSelf(ItemAlign.Start)
      .constraintSize({ maxWidth: 620 })
      .width('100%')
      .alignItems(VerticalAlign.Center)
    } else if (it.kind === 'error') {
      // E8 失败卡(LOC-F3b 改为 Windows WFB1 的 .turn.system: pad 12×16, r10, bg-elevated, shadow-sm)
      Column({ space: 0 }) {
        ErrorCardV7({
          it: it,
          locale: this.locale,
          open: idIn(this.openErr, it.id),
          onToggle: (id: string, o: boolean) => this.onErrToggle(id, o),
          onSetupModel: () => {
            this.onSetupModel()
          }
        })
        // .err-meta: 上边距 6, mono 12, secondary
        Text(this.L('stream.errMeta').replace('{s}', it.sessionId).replace('{r}', it.runId))
          .fontSize(Metrics.fontCode)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label2))
          .margin({ top: 6 })
          .width('100%')
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding({ left: 16, right: 16, top: 12, bottom: 12 })
      .backgroundColor(this.tc(Th.c.bgElevated))
      .borderRadius(Metrics.radiusCard)
      .shadow({ radius: 4, color: '#0a000000', offsetX: 0, offsetY: 1 } as ShadowOptions)
    } else if (it.kind === 'turnsum') {
      Text(turnSumText(this.L('stream.turnSum'), this.L('stream.turnSumTok'), it.turns, it.tools, it.tokens))
        .fontSize(Metrics.fontFootnote)
        .fontColor(this.tc(Th.c.label2))
        .alignSelf(ItemAlign.Start)
        .padding({ top: 2, bottom: 2 })
        .width('100%')
    }
  }
}
